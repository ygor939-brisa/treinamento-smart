(() => {
  const cleanTags=new Set(["B","STRONG","I","EM","U","S","STRIKE","UL","OL","LI","DIV","P","BR","IMG"]);
  function clean(html) {
    const source=document.createElement("template");
    source.innerHTML=html;
    const target=document.createElement("div");
    function copy(parent,node){
      if(node.nodeType===Node.TEXT_NODE){parent.append(node.textContent);return;}
      if(node.nodeType!==Node.ELEMENT_NODE || ["SCRIPT","STYLE","IFRAME","SVG"].includes(node.tagName))return;
      if(!cleanTags.has(node.tagName)){node.childNodes.forEach(child=>copy(parent,child));return;}
      const element=document.createElement(node.tagName);
      if(node.tagName==="IMG"){
        const src=node.getAttribute("src");
        if(!SmartAttachments.safe(src))return;
        element.src=src;
        element.alt="Imagem da anotação";
      }
      node.childNodes.forEach(child=>copy(element,child));
      parent.append(element);
    }
    source.content.childNodes.forEach(node=>copy(target,node));
    return target.innerHTML;
  }
  window.mountPersonalNotes=async target=>{
    if(target.dataset.mounted)return;
    target.dataset.mounted="true";
    const db=window.SmartBackend.client;
    target.innerHTML=`<section class="ops-panel notes-pad">
      <div class="ops-dialog-header"><h2>Minhas anotações</h2><button type="button" data-new>Nova anotação</button></div>
      <p role="status"></p><div class="notes-layout"><div class="notes-list"></div>
      <form hidden><label>Título<input name="title" maxlength="120" required></label>
      <div class="sticky-sheet"><div class="sticky-body" contenteditable="true" role="textbox" aria-label="Texto da anotação" aria-multiline="true"></div>
      <div class="sticky-tools" role="toolbar" aria-label="Formatação">
        <button type="button" data-format="bold" aria-label="Negrito"><b>B</b></button>
        <button type="button" data-format="italic" aria-label="Itálico"><i>I</i></button>
        <button type="button" data-format="underline" aria-label="Sublinhado"><u>U</u></button>
        <button type="button" data-format="strikeThrough" aria-label="Tachado"><s>ab</s></button>
        <button type="button" data-format="insertUnorderedList" aria-label="Lista">☷</button>
        <button type="button" data-image aria-label="Anexar imagem">▧</button>
        <input type="file" accept="image/png,image/jpeg,image/webp" hidden>
      </div></div><div class="ops-actions"><button type="submit">Salvar anotação</button><button type="button" data-delete class="ops-secondary">Excluir</button></div></form>
      </div></section>`;
    const q=selector=>target.querySelector(selector);
    const form=q("form"),body=q(".sticky-body"),status=q("[role=status]"),file=q("[type=file]");
    let notes=[], active=null, savedSelection, dirty=false;
    const value=({data,error})=>{if(error)throw error;return data;};
    function open(note) {
      if(dirty && !confirm("Descartar alterações da anotação?"))return;
      active=note;
      dirty=false;
      savedSelection=null;
      form.hidden=false;
      q("[data-delete]").hidden=!note;
      form.elements.title.value=note?.title || "";
      body.innerHTML=clean(note?.content || "");
      form.elements.title.focus();
    }
    async function refresh(){
      notes=value(await db.from("personal_notes").select("id,title,updated_at").order("updated_at",{ascending:false}));
      const list=q(".notes-list");
      list.replaceChildren();
      if(!notes.length){list.textContent="Nenhuma anotação salva.";return;}
      for(const note of notes){
        const button=document.createElement("button");
        button.type="button";
        button.className="ops-secondary";
        button.textContent=note.title;
        button.onclick=async()=>{
          try {open(value(await db.from("personal_notes").select("id,title,content").eq("id",note.id).single()));}
          catch(err){error(err);}
        };
        list.append(button);
      }
    }
    function error(err){status.textContent=err.message || "Não foi possível concluir a operação.";}
    function remember(){
      const selection=getSelection();
      if(selection.rangeCount && body.contains(selection.anchorNode) && body.contains(selection.focusNode))savedSelection=selection.getRangeAt(0).cloneRange();
    }
    function insertFocus(){
      body.focus();
      if(savedSelection){const selection=getSelection();selection.removeAllRanges();selection.addRange(savedSelection);}
    }
    async function attach(image){
      try {
        const source=await SmartAttachments.load(image);
        insertFocus();
        document.execCommand("insertImage",false,source);
        dirty=true;
        remember();
      } catch(err){error(err);}
    }
    body.oninput=()=>{dirty=true;remember();};
    body.onkeyup=body.onmouseup=remember;
    body.onpaste=event=>{
      remember();
      if(SmartAttachments.paste(event,attach))return;
      event.preventDefault();
      document.execCommand("insertText",false,event.clipboardData.getData("text/plain"));
    };
    body.ondrop=event=>event.preventDefault();
    form.elements.title.oninput=()=>{dirty=true;};
    for(const tool of target.querySelectorAll("[data-format]")){
      tool.onmousedown=event=>event.preventDefault();
      tool.onclick=()=>{remember();insertFocus();document.execCommand(tool.dataset.format);dirty=true;remember();};
    }
    q("[data-image]").onclick=()=>{remember();file.click();};
    file.onchange=()=>{attach(file.files[0]);file.value="";};
    q("[data-new]").onclick=()=>open(null);
    q("[data-delete]").onclick=async()=>{
      if(!active || !confirm("Excluir esta anotação?"))return;
      try{
        value(await db.from("personal_notes").delete().eq("id",active.id));
        active=null;dirty=false;form.hidden=true;await refresh();
      }catch(err){error(err);}
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      const title=form.elements.title.value.trim(),content=clean(body.innerHTML);
      if(!title)return;
      const button=form.querySelector('[type="submit"]');
      button.disabled=true;
      try {
        if(new Blob([content]).size>4200000)throw new Error("Reduza o tamanho ou a quantidade de imagens.");
        const query=active?db.from("personal_notes").update({title,content,updated_at:new Date().toISOString()}).eq("id",active.id)
          :db.from("personal_notes").insert({title,content});
        active=value(await query.select("id,title,content,updated_at").single());
        dirty=false;q("[data-delete]").hidden=false;
        await refresh();status.textContent="Anotação salva.";
      }catch(err){error(err);}finally{button.disabled=false;}
    };
    await refresh().catch(error);
  };
})();
