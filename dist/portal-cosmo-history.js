document.addEventListener("DOMContentLoaded",async()=>{
  const session=await window.SmartPortal.ready.catch(()=>null);
  if(!session || !window.SmartPortal.permitted("analista",session.profile))return;
  const sidebar=document.getElementById("cosmoSidebarActions");
  const db=window.SmartBackend.client;
  const button=(label,action)=>{
    const item=document.createElement("button");item.type="button";item.textContent=label;item.onclick=action;return item;
  };
  const list=document.createElement("div");list.className="cosmo-history-list";
  const heading=document.createElement("h2");heading.textContent="Conversas salvas";
  const status=document.createElement("p");status.setAttribute("role","status");
  const dialog=document.createElement("dialog");dialog.className="ops-panel content-add-dialog";
  dialog.setAttribute("aria-label","Salvar conversa do Cosmo");
  document.body.append(dialog);
  let items=[], active=null, baseline="[]", busy=false;
  const snapshot=()=>JSON.stringify(currentCosmoConversation);
  const dirty=()=>currentCosmoConversation.some(entry=>entry.role==="user") && snapshot()!==baseline;
  const result=({data,error})=>{if(error)throw error;return data;};
  const warn=error=>{status.textContent=error.message || "Não foi possível concluir a operação.";};

  function load(item){
    active=item?.id || null;
    resetCosmoConversation(item?.messages || []);
    baseline=snapshot();
    draw();
  }
  async function refresh(){
    items=result(await db.from("cosmo_conversations").select("id,title,messages,created_at")
      .eq("user_id",session.user.id).order("created_at",{ascending:false}).limit(2));
    draw();
  }
  function draw(){
    list.replaceChildren();
    if(!items.length){list.textContent="Nenhuma conversa salva.";return;}
    for(const item of items){
      const row=document.createElement("div");row.className="cosmo-history-row";
      const open=button(item.title,()=>transition(()=>load(item)));
      if(active===item.id)open.setAttribute("aria-current","true");
      const menu=document.createElement("details");
      const dots=document.createElement("summary");dots.textContent="⋯";dots.setAttribute("aria-label","Opções da conversa");
      const remove=button("Excluir",async()=>{
        if(!confirm("Excluir esta conversa salva?"))return;
        try{
          result(await db.from("cosmo_conversations").delete().eq("id",item.id).eq("user_id",session.user.id));
          if(active===item.id){active=null;baseline=snapshot();}
          await refresh();
        }catch(error){warn(error);}
      });
      menu.append(dots,remove);row.append(open,menu);list.append(row);
    }
  }
  async function save(replaceId=null){
    const first=currentCosmoConversation.find(entry=>entry.role==="user");
    if(!first){status.textContent="Inicie uma conversa para salvar.";return false;}
    if(busy || cosmoBusy){status.textContent="Aguarde a resposta do Cosmo.";return false;}
    busy=true;
    try{
      const messages=currentCosmoConversation.slice(-30);
      if(new Blob([JSON.stringify(messages)]).size>4500000)throw new Error("A conversa tem imagens demais para salvar. Inicie um novo chat para continuar.");
      active=result(await db.rpc("save_private_cosmo_chat",{
        chat_id:active,replace_id:replaceId,chat_title:first.text.slice(0,100),chat_messages:messages
      }));
      baseline=snapshot();
      status.textContent="Conversa salva.";
      await refresh();
      return true;
    }catch(error){warn(error);return false;}finally{busy=false;}
  }
  function prompt(next,allowDiscard=true){
    if(dialog.open || busy)return;
    if(cosmoBusy){status.textContent="Aguarde a resposta do Cosmo.";return;}
    dialog.replaceChildren();
    const header=document.createElement("div");header.className="ops-dialog-header";
    const title=document.createElement("h2");title.textContent="Salvar conversa?";
    const close=button("×",()=>dialog.close());close.className="ops-close";close.setAttribute("aria-label","Cancelar");
    header.append(title,close);dialog.append(header);
    let replace=null;
    if(!active && items.length>=2){
      const field=document.createElement("label");
      field.textContent="Limite de duas conversas. Escolha qual substituir.";
      replace=document.createElement("select");
      replace.append(new Option("Selecione uma conversa",""),...items.map(item=>new Option(item.title,item.id)));
      field.append(replace);dialog.append(field);
    }
    const actions=document.createElement("div");actions.className="ops-actions";
    const note=document.createElement("p");note.setAttribute("role","status");
    const confirmSave=button("Salvar",async()=>{
      if(replace && !replace.value){note.textContent="Escolha a conversa que será substituída.";return;}
      confirmSave.disabled=true;
      if(await save(replace?.value || null)){dialog.close();next?.();}
      else {note.textContent=status.textContent;confirmSave.disabled=false;}
    });
    actions.append(confirmSave);
    if(allowDiscard){const discard=button("Descartar",()=>{resetCosmoConversation();active=null;baseline="[]";dialog.close();next?.();});discard.className="ops-secondary";actions.append(discard);}
    dialog.append(note,actions);dialog.showModal();
  }
  function transition(next){
    if(cosmoBusy){status.textContent="Aguarde a resposta do Cosmo.";return true;}
    if(!dirty()){next();return false;}
    prompt(next);return true;
  }
  sidebar.append(button("＋ Novo chat",()=>transition(()=>load(null))),button("Fechar conversa",()=>transition(()=>load(null))),button("Salvar no histórico",()=>{
    if(!active && items.length>=2 && dirty())prompt(null,false);else save();
  }));
  if(window.SmartPortal.canPublish("cosmo",session.profile)){
    const config=document.createElement("a");config.href="#cosmo-config";config.textContent="Configurar Cosmo";
    sidebar.append(config,button("Adicionar ao contexto",async()=>{
      const question=currentCosmoConversation.findLast(message=>message.role==="user");
      const answer=currentCosmoConversation.at(-1);
      if(!question || answer?.role!=="assistant" || answer.text.startsWith("No momento não consigo")){
        status.textContent="Aguarde uma resposta do Cosmo.";return;
      }
      try{
        await window.SmartBackend.saveKnowledge({title:"Conversa salva: "+question.text.slice(0,70),category:"Conversa do operador",question:question.text,answer:answer.text});
        status.textContent="Conversa adicionada ao contexto.";
      }catch(error){warn(error);}
    }));
  }
  sidebar.append(heading,list,status);
  window.guardCosmoExit=next=>{
    if(!dirty() && !cosmoBusy)return false;
    transition(next);return true;
  };
  document.addEventListener("click",event=>{
    const link=event.target.closest("a[href]");
    if(!link || event.defaultPrevented || link.target || event.ctrlKey || event.metaKey || event.shiftKey ||
      !document.querySelector('[data-page="analista"].active') || link.origin!==location.origin || link.pathname===location.pathname)return;
    const destination=link.href;
    if(window.guardCosmoExit(()=>location.assign(destination)))event.preventDefault();
  },true);
  window.addEventListener("beforeunload",event=>{
    if(document.querySelector('[data-page="analista"].active') && dirty()){event.preventDefault();event.returnValue="";}
  });
  await refresh().catch(warn);
});
