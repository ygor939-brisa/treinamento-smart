(() => {
  const el = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const button = (label, className) => {
    const element = el("button",label,className);
    element.type = "button";
    return element;
  };
  function makeDialog(label) {
    const dialog = el("dialog",null,"ops-panel content-add-dialog team-chat-dialog");
    dialog.setAttribute("aria-label",label);
    const heading = el("div",null,"ops-dialog-header");
    const title = el("h2",label);
    const close = button("×","ops-close");
    close.setAttribute("aria-label","Fechar");
    close.onclick = () => dialog.close();
    heading.append(title,close);
    dialog.append(heading);
    document.body.append(dialog);
    return {dialog,title};
  }

  function operationMenu(profile) {
    const fab = el("div",null,"team-fab");
    const menu = el("div",null,"team-fab-menu");
    menu.hidden = true;
    const toggle = button("•••","team-toggle");
    toggle.setAttribute("aria-label","Atalhos do portal");
    toggle.setAttribute("aria-expanded","false");
    const setOpen = value => {
      menu.hidden = !value;
      toggle.setAttribute("aria-expanded",String(value));
      toggle.textContent = value ? "×" : "•••";
    };
    toggle.onclick = () => setOpen(menu.hidden);
    if (window.SmartPortal.permitted("analista",profile)) {
      const cosmo = button("Cosmo");
      cosmo.onclick = () => { setOpen(false); openCosmo(); };
      menu.append(cosmo);
    }
    const notes = button("Anotações");
    notes.onclick = () => {
      setOpen(false);
      openNotes();
    };
    menu.append(notes);
    fab.append(menu,toggle);
    document.body.append(fab);
    return {menu,closeMenu:() => setOpen(false)};
  }

  let cosmoDialog;
  function openCosmo() {
    if (cosmoDialog) { cosmoDialog.showModal(); return; }
    const {dialog} = makeDialog("Cosmo");
    cosmoDialog = dialog;
    const history = [];
    const messages = el("div",null,"team-messages");
    messages.setAttribute("aria-live","polite");
    messages.append(el("p","Olá. Como posso ajudar?"));
    const form = el("form");
    form.innerHTML='<label>Pergunte ao Cosmo<textarea name="question" rows="2" maxlength="600"></textarea></label><div class="ops-actions"><button type="button" class="ops-secondary" data-image aria-label="Anexar imagem">▧</button><button type="submit">Enviar</button></div><input type="file" accept="image/png,image/jpeg,image/webp" hidden><span data-file-label></span>';
    let image=null;
    const picker=form.querySelector('[type="file"]'), label=form.querySelector("[data-file-label]");
    async function setImage(file){
      if(!file)return;
      try {image=await SmartAttachments.load(file,"image",1000000);label.textContent=file.name || "Imagem anexada";}
      catch(error){label.textContent=error.message;}
    }
    form.querySelector("[data-image]").onclick=()=>picker.click();
    picker.onchange=()=>{setImage(picker.files[0]);picker.value="";};
    form.elements.question.onpaste=event=>SmartAttachments.paste(event,setImage);
    form.elements.question.onkeydown=event=>{
      if(event.key==="Enter" && !event.shiftKey && !event.isComposing){event.preventDefault();form.requestSubmit();}
    };
    dialog.append(messages,form);
    form.onsubmit = async event => {
      event.preventDefault();
      const input = form.elements.question;
      const question = input.value.trim() || (image ? "Pode analisar esta imagem no contexto da operação?" : "");
      const submit = form.querySelector('[type="submit"]');
      if (!question || submit.disabled) return;
      const attachment=image;image=null;label.textContent="";
      messages.append(el("p",question,"sent"));
      messages.scrollTop = messages.scrollHeight;
      input.value = "";
      submit.disabled = true;
      let answer;
      try {
        answer = await window.SmartBackend.askCosmo(question,history.slice(-12),[],attachment);
        if (answer) history.push({role:"user",text:question},{role:"assistant",text:answer});
      } catch (error) { console.error("Cosmo nos atalhos",error); }
      messages.append(el("p",answer || "No momento não consigo responder a pergunta. Tente novamente mais tarde."));
      messages.scrollTop = messages.scrollHeight;
      submit.disabled = false;
      if (dialog.open) input.focus();
    };
    dialog.showModal();
  }

  let notesDialog;
  function openNotes() {
    if (notesDialog) {
      notesDialog.render();
      notesDialog.dialog.showModal();
      return;
    }
    const {dialog} = makeDialog("Anotações");
    const form = el("form");
    form.innerHTML = '<label>Tipo<select name="type"><option value="free">Nota livre</option><option value="plate">Por placa</option></select></label><fieldset hidden><legend>Informações do veículo</legend><div class="ops-form-grid"><label>Placa<input name="plate" maxlength="8"></label><label>Data<input name="date" type="date"></label><label>Hora<input name="time" type="time"></label></div></fieldset><label>Observação<textarea name="text" rows="3" required></textarea></label><button type="submit">Salvar anotação</button>';
    const list = el("div",null,"ops-list");
    dialog.append(form,list);
    const key = "smartQuickNotesV1";
    const getNotes = () => {
      try { return JSON.parse(localStorage.getItem(key) || "[]"); }
      catch { return []; }
    };
    const save = entries => localStorage.setItem(key,JSON.stringify(entries));
    const fields = form.querySelector("fieldset");
    form.elements.type.onchange = () => {
      const byPlate = form.elements.type.value === "plate";
      fields.hidden = !byPlate;
      fields.disabled = !byPlate;
      for (const input of fields.querySelectorAll("input")) input.required = byPlate;
    };
    function render() {
      const entries = getNotes();
      list.replaceChildren();
      if (!entries.length) list.append(el("p","Nenhuma anotação salva."));
      for (const note of entries) {
        const item = el("article");
        const remove = button("×","ops-close");
        remove.setAttribute("aria-label","Excluir anotação");
        remove.onclick = () => { save(entries.filter(entry => entry.id !== note.id)); render(); };
        item.append(el("strong",note.type === "plate" ? note.plate : "Nota livre"),
          el("small",note.type === "plate" ? note.date + " · " + note.time : new Date(note.createdAt).toLocaleString("pt-BR")),
          el("p",note.text || note.observation),remove);
        list.append(item);
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      const data = new FormData(form);
      const text = data.get("text").trim();
      if (!text) return;
      const type = data.get("type");
      const note = { id:crypto.randomUUID(), type, createdAt:Date.now() };
      if (type === "plate") {
        Object.assign(note,{plate:data.get("plate").trim().toUpperCase(),date:data.get("date"),time:data.get("time"),observation:text});
      } else note.text = text;
      save([note,...getNotes()]);
      form.reset();
      form.elements.type.onchange();
      render();
    };
    notesDialog = {dialog,render};
    form.elements.type.onchange();
    render();
    dialog.showModal();
  }

  window.SmartPortal.ready.then(session => {
    if (!session) return;
    const db = window.SmartBackend.client;
    const existingMenu = document.getElementById("workspaceFabMenu");
    const workspace = existingMenu ? {
      menu:existingMenu,
      closeMenu() {
        const toggle = document.getElementById("workspaceFabToggle");
        existingMenu.hidden = true;
        toggle.textContent = "•••";
        toggle.setAttribute("aria-expanded","false");
        for (const panel of document.querySelectorAll("#floatingCosmoPanel,#floatingNotesPanel")) panel.hidden = true;
      }
    } : operationMenu(session.profile);
    const entry=button("","workspace-chat-toggle");
    entry.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 4h16v12H9l-5 4z"/><path d="M8 9h8m-8 3h5"/></svg><span class="workspace-chat-count" hidden></span>';
    entry.setAttribute("aria-label","Chat interno");
    const header=document.querySelector(".workspace-bar");
    if(!header)return;
    header.querySelector(".workspace-logout").before(entry);

    const {dialog,title} = makeDialog("Chat interno");
    dialog.classList.add("team-chat-dock");
    const minimize=button("−","ops-close");
    minimize.setAttribute("aria-label","Minimizar chat");
    dialog.querySelector(".ops-close").before(minimize);
    const restore=button("Chat interno","team-chat-restore");
    restore.hidden=true;
    document.body.append(restore);
    const back=button("← Contatos","ops-secondary");
    const status=el("p");
    status.setAttribute("role","status");
    const contacts=el("div",null,"team-contacts");
    const messages=el("div",null,"team-messages");
    messages.setAttribute("aria-label","Mensagens");
    messages.tabIndex=0;
    const form=el("form");
    form.innerHTML='<label>Mensagem<textarea name="body" rows="2" maxlength="2000"></textarea></label><div class="team-compose"><button type="button" class="ops-secondary" data-attach="image" aria-label="Anexar imagem">▧</button><button type="button" class="ops-secondary" data-attach="gif">GIF</button><button type="button" class="ops-secondary" data-stickers aria-label="Figurinhas">☺</button><button type="submit">Enviar</button></div><div data-choices hidden></div><div data-preview hidden></div><input type="file" hidden>';
    let attachment=null;
    const picker=form.querySelector('[type="file"]');
    const preview=form.querySelector("[data-preview]");
    const choices=form.querySelector("[data-choices]");
    function attach(data,kind){
      attachment=data?{data,kind}:null;
      preview.hidden=!attachment;
      preview.replaceChildren();
      if(!attachment)return;
      const image=el("img");image.src=data;image.alt="Anexo";
      const remove=button("×","ops-close");remove.setAttribute("aria-label","Remover anexo");remove.onclick=()=>attach(null);
      preview.append(image,remove);
    }
    async function readAttachment(file,kind){
      try{attach(await SmartAttachments.load(file,kind),kind);}
      catch(error){status.textContent=error.message;}
    }
    form.querySelectorAll("[data-attach]").forEach(control=>control.onclick=()=>{
      picker.dataset.kind=control.dataset.attach;
      picker.accept=picker.dataset.kind==="gif"?"image/gif":"image/png,image/jpeg,image/webp";
      picker.click();
    });
    picker.onchange=()=>{const file=picker.files[0];if(file)readAttachment(file,picker.dataset.kind);picker.value="";};
    for(const mark of ["👍","👏","✅","🎉","🚚","🙌","😂","❤️"]){
      const control=button(mark,"ops-secondary");
      control.onclick=()=>{attach(SmartAttachments.sticker(mark),"sticker");choices.hidden=true;};
      choices.append(control);
    }
    form.querySelector("[data-stickers]").onclick=()=>{choices.hidden=!choices.hidden;};
    form.elements.body.onpaste=event=>SmartAttachments.paste(event,file=>readAttachment(file,file.type==="image/gif"?"gif":"image"));
    form.elements.body.onkeydown=event=>{
      if(event.key==="Enter" && !event.shiftKey && !event.isComposing){event.preventDefault();form.requestSubmit();}
    };
    dialog.append(back,status,contacts,messages,form);
    const roles={admin:"Administração",coordinator:"Coordenação",supervisor:"Supervisão",operator:"Operação"};
    let peer=null, minimized=false, currentKey=null, refreshing=false, upcoming=false, unread=0;
    const reported=new Map();
    const value=({data,error})=>{if(error)throw error;return data;};

    function badge() {
      const counter=entry.querySelector(".workspace-chat-count");
      counter.hidden=!unread;counter.textContent=String(unread);
      entry.setAttribute("aria-label",unread?"Chat interno, "+unread+" não lidas":"Chat interno");
      restore.textContent=(peer?.name || "Chat interno")+(unread?" · "+unread:"");
      const cleanTitle=document.title.replace(/^\(\d+\) /,"");
      const next=unread?"("+unread+") "+cleanTitle:cleanTitle;
      if(document.title!==next)document.title=next;
    }
    const titleTag=document.querySelector("title");
    if(titleTag) new MutationObserver(badge).observe(titleTag,{childList:true,characterData:true,subtree:true});

    function open() {
      if(!dialog.open)dialog.show();
      minimized=false;
      restore.hidden=true;
    }
    function show(contact, focus=false) {
      peer=contact;
      dialog.classList.toggle("team-chat-directory",!contact);
      currentKey=null;
      const initials=contact?.name.trim().split(/\s+/).slice(0,2).map(word=>word[0].toUpperCase()).join("");
      title.textContent=contact ? initials+" · "+contact.name : "Chat interno";
      back.hidden=messages.hidden=form.hidden=!contact;
      contacts.hidden=Boolean(contact);
      messages.replaceChildren();
      form.reset();attach(null);choices.hidden=true;
      status.textContent="Carregando…";
      refresh();
      if(focus && contact)form.elements.body.focus();
    }
    function renderContacts(rows) {
      const focused=document.activeElement?.dataset.contact;
      contacts.replaceChildren();
      for(const contact of rows.filter(row=>row.online || row.unread>0 || row.has_conversation)) {
        const control=button("","ops-secondary team-contact");
        control.dataset.contact=contact.id;
        const initials=contact.name.trim().split(/\s+/).slice(0,2).map(word=>word[0].toUpperCase()).join("");
        const avatar=el("span",initials || "•","team-avatar "+contact.role);
        avatar.setAttribute("aria-hidden","true");
        const description=el("span");
        description.append(el("strong",contact.name),el("small",(roles[contact.role] || contact.role)+(contact.online?" · Disponível":" · Offline")));
        control.append(avatar,description);
        if(contact.unread)control.append(el("span",String(contact.unread),"team-unread"));
        control.onclick=()=>show(contact,true);
        contacts.append(control);
        if(focused===contact.id)control.focus();
      }
      status.textContent=contacts.children.length?"":"Nenhum contato disponível no momento.";
    }
    async function refresh() {
      if(refreshing){upcoming=true;return;}
      refreshing=true;
      try {
        const contactsData=value(await db.rpc("team_chat_contacts"));
        unread=contactsData.reduce((total,contact)=>total+contact.unread,0);
        const incoming=contactsData.find(contact=>contact.unread>(reported.get(contact.id)||0));
        reported.clear();
        for(const contact of contactsData)reported.set(contact.id,contact.unread);
        badge();
        if(incoming && (!dialog.open || !peer) && !minimized) {
          open();show(incoming);
        }
        if(!dialog.open)return;
        const active=peer;
        if(!active){renderContacts(contactsData);return;}
        const current=contactsData.find(contact=>contact.id===active.id);
        const own=session.user.id;
        const rows=value(await db.from("team_chat_messages").select("id,sender_id,body,created_at,media_kind")
          .or("and(sender_id.eq."+own+",recipient_id.eq."+active.id+"),and(sender_id.eq."+active.id+",recipient_id.eq."+own+")")
          .order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100));
        if(!dialog.open || peer?.id!==active.id)return;
        const key=rows.map(row=>row.id).join(",");
        if(key!==currentKey){
          const follow=currentKey===null || messages.scrollHeight-messages.scrollTop-messages.clientHeight<40;
          currentKey=key;
          messages.replaceChildren(...[...rows].reverse().map(row=>{
            const sent=row.sender_id===own;
            const bubble=el("p",(sent?"Você":active.name)+" · "+new Date(row.created_at).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"})+"\n"+row.body,sent?"sent":"");
            if(row.media_kind){
              const image=el("img",null,row.media_kind==="sticker"?"team-sticker":"");
              image.alt=row.media_kind==="sticker"?"Figurinha":"Imagem da conversa";
              image.loading="lazy";
              bubble.append(image);
              db.from("team_chat_messages").select("media").eq("id",row.id).single().then(({data,error})=>{
                if(!error && data && SmartAttachments.safe(data.media))image.src=data.media;
              });
            }
            return bubble;
          }));
          if(follow)messages.scrollTop=messages.scrollHeight;
        }
        status.textContent=!current?.online?"Contato offline.":rows.length?"":"Comece a conversa enviando uma mensagem.";
        if(document.visibilityState==="visible" && current?.unread){
          const latest=rows.find(row=>row.sender_id===active.id);
          if(latest){
            value(await db.rpc("team_chat_read",{peer:active.id,through_time:latest.created_at}));
            upcoming=true;
          }
        }
      } catch(error) {
        if(dialog.open){console.error("Chat interno",error);status.textContent="O chat interno está indisponível no momento.";}
      } finally {
        refreshing=false;
        if(upcoming){upcoming=false;refresh();}
      }
    }
    back.onclick=()=>show(null);
    entry.onclick=()=>{workspace.closeMenu();open();show(null);};
    minimize.onclick=()=>{
      minimized=true;
      dialog.close();
      restore.hidden=false;
      badge();
    };
    restore.onclick=()=>{open();show(peer);};
    form.onsubmit=async event=>{
      event.preventDefault();
      const input=form.elements.body;
      const message=input.value.trim();
      if((!message && !attachment) || !peer || form.querySelector('[type="submit"]').disabled)return;
      const recipient=peer.id;
      const submit=form.querySelector('[type="submit"]');
      submit.disabled=true;
      try {
        value(await (attachment?db.rpc("team_chat_send_media",{peer:recipient,message,attachment:attachment.data,attachment_kind:attachment.kind}):db.rpc("team_chat_send",{peer:recipient,message})));
        if(peer?.id===recipient){input.value="";attach(null);await refresh();}
      } catch(error) {
        if(dialog.open && peer?.id===recipient)status.textContent=error.message || "Não foi possível enviar.";
      } finally {submit.disabled=false;}
    };
    dialog.addEventListener("close",()=>{if(!dialog.open && !minimized){peer=null;form.reset();}});
    const heartbeat=()=>{
      db.rpc("team_chat_heartbeat").then(({error})=>{
        if(error)console.error("Presença do chat interno",error);
      });
    };
    heartbeat();
    refresh();
    window.setInterval(heartbeat,30000);
    window.setInterval(refresh,5000);
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"){heartbeat();refresh();}});
  }).catch(error => console.error("Atalhos do portal",error));
})();
