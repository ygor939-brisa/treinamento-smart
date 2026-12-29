(() => {
  const backend = window.SmartBackend;
  const bucket = "portal-publications";
  let cache;
  const specs = {
    keyboard: {route:"manuais", label:"Adicionar manual de teclado", pdf:true},
    technology: {route:"manuais-tecnologia", label:"Adicionar manual de tecnologia", pdf:true},
    "risk-map": {route:"mapa-risco", label:"Adicionar mapa de risco"},
    news: {route:"novidades", label:"Adicionar novidade"},
    unlock: {route:"desbloqueio", label:"Adicionar material de desbloqueio", pdf:true},
    cosmo: {route:"cosmo-config", label:"Configuração do Cosmo", pdf:true},
  };
  const result = response => { if (response.error) throw response.error; return response.data; };
  function list() {
    if (!backend?.configured) return Promise.resolve([]);
    if (!cache) cache = (async () => {
      const records = result(await backend.client.from("portal_publications")
.select("id,category,title,description,technology,object_path,created_at,document_kind,legacy_key,retired").order("created_at",{ascending:false}));
      return records.map(item => ({...item,createdAt:Date.parse(item.created_at),
        mime:["keyboard","technology","unlock"].includes(item.category) ? "application/pdf" : "",
        fileName:item.object_path?.split("/").at(-1),
        url:item.object_path ? backend.client.storage.from(bucket).getPublicUrl(item.object_path).data.publicUrl : null}));
    })().catch(error => { cache = null; throw error; });
    return cache;
  }
  async function uploadFile(area,file,userId) {
    const ext = {"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg","image/webp":"webp"}[file?.type];
    const acceptable = specs[area].pdf ? ext === "pdf" : ext && ext !== "pdf";
    if (!file?.size || !acceptable || file.size > 25 * 1024 * 1024) throw new Error("Escolha um arquivo do formato indicado de até 25 MB.");
    if (ext === "pdf" && await file.slice(0,5).text() !== "%PDF-") throw new Error("O arquivo selecionado não é um PDF válido.");
    const path = [area,userId,crypto.randomUUID() + "." + ext].join("/");
    const storage = backend.client.storage.from(bucket);
    result(await storage.upload(path,file,{contentType:file.type,upsert:false}));
    return path;
  }
  async function addPublic(area,data,userId) {
    const path=await uploadFile(area,data.get("file"),userId);
    const storage=backend.client.storage.from(bucket);
    try {
      result(await backend.client.from("portal_publications").insert({
        category:area,title:data.get("title").trim(),description:data.get("description").trim(),
        technology:data.get("technology") || "",object_path:path,document_kind:data.get("documentKind") || "manual"
      }));
    } catch (error) {
      await storage.remove([path]);
      throw error;
    }
    cache = null;
    if (area === "keyboard") await renderManuals();
    else if (area === "technology") await renderTechnologyManuals();
    else if(area==="unlock") await showUnlockPublications();
    else await renderMediaPages();
  }
  async function readPdf(file) {
    const base = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
    const pdfjs = await import(base + "pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
    const task = pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
    try {
      const doc = await task.promise;
      let text = "";
      for (let page=1;page<=doc.numPages && page<=150 && text.length<40000;page+=1) {
        const content = await (await doc.getPage(page)).getTextContent();
        text += content.items.map(item => item.str || "").join(" ") + "\n";
      }
      if (!text.trim()) {
        const chunks = [];
        for (let page=1;page<=Math.min(doc.numPages,8);page+=1) {
          const pdfPage = await doc.getPage(page);
          const viewport = pdfPage.getViewport({scale:1.45});
          const canvas=document.createElement("canvas");
          canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
          await pdfPage.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
          const image=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
          if(image) chunks.push(await readImage(image));
        }
        text=chunks.join("\n");
      }
      return text.trim().slice(0,40000);
    } finally { await task.destroy(); }
  }
  async function readOffice(file) {
    const {default:JSZip} = await import("https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm");
    const zip = await JSZip.loadAsync(file);
    const files = Object.keys(zip.files).filter(name => /^word\/document\.xml$|^ppt\/slides\/slide\d+\.xml$|^xl\/sharedStrings\.xml$|^xl\/worksheets\/sheet\d+\.xml$/.test(name)).slice(0,100);
    let output="";
    for (const name of files) {
      const xml = new DOMParser().parseFromString(await zip.file(name).async("string"),"text/xml");
      output += [...xml.getElementsByTagName("*")].filter(node=>["t","v"].includes(node.localName)).map(node=>node.textContent).join(" ")+"\n";
      if(output.length>=40000) break;
    }
    return output.trim().slice(0,40000);
  }
  async function readImage(file) {
    const {createWorker} = await import("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/+esm");
    const worker = await createWorker("por");
    try { return (await worker.recognize(file)).data.text.trim().slice(0,40000); }
    finally { await worker.terminate(); }
  }
  async function addContext(data) {
    let context = data.get("description").trim();
    const file = data.get("file");
    if (file?.size) {
      if (file.size > 25 * 1024 * 1024) throw new Error("Escolha um arquivo de até 25 MB.");
      if (file.type === "application/pdf") {
        const extracted = await readPdf(file);
        if (!extracted && !context) throw new Error("Este PDF não tem texto selecionável. Cole o conteúdo no campo de contexto.");
        context += "\n" + extracted;
      } else if (/\.(txt|md|csv|json)$/i.test(file.name)) context += "\n" + (await file.text()).slice(0,40000);
      else if (/\.(docx|xlsx|pptx)$/i.test(file.name)) context += "\n" + await readOffice(file);
      else if (/^image\/(png|jpeg|webp)$/.test(file.type)) context += "\n" + await readImage(file);
      else throw new Error("Use PDF, documento Office moderno, imagem ou arquivo de texto.");
    }
    context = context.trim();
    if (context.length < 3) throw new Error("Escreva um contexto ou selecione um manual com texto.");
    const title = data.get("title").trim();
    const chunks = context.match(/[\s\S]{1,3500}/g);
    result(await backend.client.from("knowledge_entries").insert(chunks.map((answer,index) => ({
      title:chunks.length > 1 ? title + " · parte " + (index+1) : title,category:"Manual do Cosmo",answer,
    }))));
  }
  async function showUnlockPublications() {
    const page=document.querySelector('[data-page="desbloqueio"]');
    if(!page) return;
    let section=page.querySelector("[data-unlock-documents]");
    if(!section){section=document.createElement("section");section.dataset.unlockDocuments="";section.className="ops-shell";page.append(section);}
    const items=(await list()).filter(item=>item.category==="unlock");
    section.replaceChildren();
    for(const item of items){
      const button=document.createElement("button");
      button.className="stored-manual-link";button.type="button";button.textContent=item.title;
      button.onclick=()=>openStoredManual(item.id);section.append(button);
    }
  }
  async function saveManual(item, values, file) {
    const session = await window.SmartPortal.ready;
    const hasNew = Boolean(file?.size);
    const storage = backend.client.storage.from(bucket);
    const path = hasNew ? await uploadFile(item.category,file,session.user.id) : item.object_path || null;
    try {
      if (item.legacy_key) {
        const attrs = {category:item.category,technology:item.technology,document_kind:item.document_kind,
          legacy_key:item.legacy_key,title:item.title,description:item.description || "",...values,object_path:path};
        const table=backend.client.from("portal_publications");
        result(await (item.publication_id ? table.update({...values,object_path:path}).eq("id",item.publication_id) : table.insert(attrs)).select("id").single());
      } else {
        result(await backend.client.from("portal_publications").update({...values,object_path:path}).eq("id",item.id).select("id").single());
      }
    } catch(error) {
      if (hasNew) await storage.remove([path]);
      throw error;
    }
    if (item.object_path && item.object_path!==path) await storage.remove([item.object_path]);
  }
  async function showLibrary(area,target) {
    const context=area==="cosmo";
    const items=context ? result(await backend.client.from("knowledge_entries").select("id,title,answer,category").order("created_at",{ascending:false}).limit(100)) :
      (await listPortalMaterials()).filter(item=>item.category===area);
    target.replaceChildren();
    if(!items.length) target.append(document.createTextNode("Nenhum material cadastrado."));
    for(const item of items){
      const row=document.createElement("details");
      row.className="library-entry";
      row.name="library-"+area;
      const title=document.createElement("summary");title.textContent=item.title;
      const actions=document.createElement("div");actions.className="ops-actions";
      for(const [label,edit] of [["Editar",true],["Excluir",false]]) {
        const button=document.createElement("button");button.type="button";button.className="ops-secondary";button.textContent=label;
        button.onclick=async()=>{
          const table=context?"knowledge_entries":"portal_publications";
          if(edit) {
            const previous=row.querySelector("form");
            if (previous) { previous.querySelector("input").focus(); return; }
            const form=document.createElement("form");
            const name=document.createElement("input");name.value=item.title;name.required=true;name.setAttribute("aria-label","Título");
            const description=document.createElement("textarea");description.value=context?item.answer:item.description;description.setAttribute("aria-label",context?"Contexto":"Descrição");
            const submit=document.createElement("button");submit.textContent="Salvar alterações";
            const replace=document.createElement("input");
            replace.type="file";replace.accept=specs[area].pdf ? "application/pdf" : "image/png,image/jpeg,image/webp";
            form.append(name,description);
            if (!context) {
              const label=document.createElement("label");
              label.textContent=specs[area].pdf ? "Substituir PDF (opcional)" : "Substituir imagem (opcional)";
              label.append(replace);form.append(label);
            }
            form.append(submit);row.append(form);name.focus();
            form.onsubmit=async event=>{
              event.preventDefault();submit.disabled=true;
              try {
                const values={title:name.value.trim(),[context?"answer":"description"]:description.value.trim()};
                if (!context && (item.legacy_key || item.object_path)) {
                  await saveManual(item,values,replace.files[0]);
                } else if (!context && item.file) {
                  const file=replace.files[0];
                  if(file && (file.type!=="application/pdf" || await file.slice(0,5).text()!=="%PDF-")) throw new Error("Selecione um PDF válido.");
                  await window.ManualStore.add({...item,...values,...(file?{file,mime:file.type,fileName:file.name}:{})});
                } else result(await backend.client.from(table).update(values).eq("id",item.id).select("id").single());
                await refreshLibrary(area,target);
              }
              catch(error){showToast(error.message);submit.disabled=false;}
            };
          } else if(confirm("Excluir este material da biblioteca?")) {
            try {
              if (item.legacy_key) {
                const registry=backend.client.from(table);
                const changes={object_path:null,retired:true};
                result(await (item.publication_id ? registry.update(changes).eq("id",item.publication_id) : registry.insert({
                  ...changes,legacy_key:item.legacy_key,category:item.category,technology:item.technology,document_kind:item.document_kind,
                  title:item.title,description:item.description || ""
                })).select("id").single());
              } else if (!context && item.file) await window.ManualStore.remove(item.id);
              else result(await backend.client.from(table).delete().eq("id",item.id).select("id").single());
              if (!context && item.object_path) await backend.client.storage.from(bucket).remove([item.object_path]);
              await refreshLibrary(area,target);
            }
            catch(error){showToast(error.message);}
          }
        };
        actions.append(button);
      }
      row.append(title,actions);target.append(row);
    }
  }
  async function refreshLibrary(area,target) {
    cache=null;
    await showLibrary(area,target);
    if(area==="keyboard") await renderManuals();
    else if(area==="technology") await renderTechnologyManuals();
    else if(area==="unlock") await showUnlockPublications();
    else if(area!=="cosmo") await renderMediaPages();
  }
  function mount(area,session) {
    const spec = specs[area];
    const section = document.querySelector('[data-page="' + spec.route + '"]');
    if (!section) return;
    const toolbar = document.createElement("div");
    toolbar.className = "content-add-toolbar";
    const open = document.createElement("button");
    open.className = "primary-button";
    open.type = "button";
    open.textContent = spec.label;
    toolbar.append(open);
    const anchor = section.querySelector(".inner-hero") || section.firstElementChild;
    if (area !== "cosmo") { if (anchor) anchor.after(toolbar); else section.prepend(toolbar); }
    const dialog = document.createElement("dialog");
    dialog.className = "content-add-dialog ops-panel";
    const form = document.createElement("form");
    const context = area === "cosmo";
    form.innerHTML = '<div class="ops-dialog-header content-add-heading"><h2>' + spec.label + '</h2><button type="button" class="ops-close" aria-label="Fechar" data-close>×</button></div>' +
      (context ? '<p>Importe um manual com texto selecionável ou escreva uma orientação. Para salvar uma conversa, use o botão no próprio chat.</p>' : '') +
      '<label>Título<input name="title" minlength="2" maxlength="120" required /></label>' +
      (context ? '<label>Texto do contexto<textarea name="description" rows="5" maxlength="40000"></textarea></label>' : '<label>Descrição (opcional)<textarea name="description" rows="3" maxlength="1500"></textarea></label>') +
      (spec.pdf && !context ? '<label>Tecnologia<select name="technology" required></select></label><label>Tipo de documento<select name="documentKind"><option value="manual">Manual do equipamento ou plataforma</option><option value="procedure">Manual de procedimento</option></select></label>' : '') +
      '<label>' + (context ? 'Manual (opcional)' : 'Arquivo') + '<input type="file" name="file" accept="' +
(context ? "application/pdf,.txt,.md,.csv,.json,.docx,.xlsx,.pptx,image/png,image/jpeg,image/webp" : spec.pdf ? "application/pdf" : "image/png,image/jpeg,image/webp") + '"' + (context ? "" : " required") + ' /></label><p role="status" class="ops-status"></p><button type="submit">Salvar</button>';
    if (form.elements.technology) {
      const choices = area === "keyboard" ? keyboardCatalog() : area === "unlock" ? technologies.filter(tech=>!tech.choices) : softwareTechnologies;
      form.elements.technology.replaceChildren(...choices.map(tech => new Option(tech.name,tech.id)));
    }
    const library=document.createElement("div");library.className="ops-list";
    const heading=document.createElement("h2");heading.textContent="Materiais cadastrados";
    if(context) {
      const shell=document.createElement("div");shell.className="ops-shell";
      const panel=document.createElement("section");panel.className="ops-panel";panel.append(form,heading,library);shell.append(panel);section.append(shell);
      form.querySelector("[data-close]").hidden=true;
      const chatLink=document.createElement("a");chatLink.href="index.html#analista";chatLink.textContent="Voltar para o Cosmo";shell.prepend(chatLink);
      const config=document.createElement("a");config.href="index.html#cosmo-config";config.className="primary-button";config.textContent="Configurar Cosmo";
      const chat=document.querySelector('[data-page="analista"]');chat.prepend(config);
      showLibrary(area,library).catch(console.error);
    } else {
      const managed=document.createElement("details");
      managed.className="library-picker";
      const label=document.createElement("summary");
      label.textContent="Materiais cadastrados";
      managed.append(label,library);
      const dialogHeading=form.querySelector(".content-add-heading");
      dialog.append(dialogHeading,managed,form);
      document.body.append(dialog);
      dialog.addEventListener("close",()=>{managed.open=false;});
    }
    const notice = form.querySelector("[role=status]");
    dialog.querySelector("[data-close]")?.addEventListener("click",()=>dialog.close());
    open.onclick = () => { notice.textContent = ""; dialog.showModal(); showLibrary(area,library).catch(error=>{notice.textContent=error.message;}); };
    form.addEventListener("submit",async event => {
      event.preventDefault();
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      notice.textContent = "Salvando…";
      try {
        const data = new FormData(form);
        if (context) await addContext(data); else await addPublic(area,data,session.user.id);
        form.reset();
        if (dialog.open) dialog.close();
        await showLibrary(area,library);
        showToast(context ? "Contexto adicionado ao Cosmo." : "Material publicado.");
      } catch (error) { notice.textContent = error.message || "Não foi possível adicionar o material."; }
      finally { button.disabled = false; }
    });

  }
  function mountChatHistory(session) {
    const chat = document.querySelector('[data-page="analista"]');
    if (!chat || !window.SmartPortal.permitted("analista",session.profile)) return;
    const controls = document.createElement("div");
    controls.className="content-add-toolbar ops-actions";
    const save=document.createElement("button"), history=document.createElement("button");
    save.textContent="Salvar no meu histórico";history.textContent="Minhas conversas";
    for(const button of [save,history]){button.type="button";button.className="primary-button";}
    const dialog=document.createElement("dialog");dialog.className="ops-panel content-add-dialog";
    const list=document.createElement("div");list.className="ops-list";
    const heading=document.createElement("div");heading.className="ops-dialog-header";
    const title=document.createElement("h2");title.textContent="Minhas conversas";
    const close=document.createElement("button");close.type="button";close.className="ops-close";
    close.textContent="×";close.setAttribute("aria-label","Fechar");close.onclick=()=>dialog.close();
    heading.append(title,close);dialog.append(heading,list);document.body.append(dialog);
    save.onclick=async()=>{
      const messages=currentCosmoConversation.slice(-30);
      const question=messages.find(message=>message.role==="user");
      if(!question || messages.at(-1)?.role!=="assistant"){showToast("Converse com o Cosmo antes de salvar.");return;}
      save.disabled=true;
      try {
        result(await backend.client.from("cosmo_conversations").insert({user_id:session.user.id,title:question.text.slice(0,100),messages}));
        showToast("Conversa salva no seu histórico.");
      } catch(error){showToast(error.message);} finally{save.disabled=false;}
    };
    history.onclick=async()=>{
      list.textContent="Carregando…";dialog.showModal();
      try {
        const items=result(await backend.client.from("cosmo_conversations").select("title,messages,created_at").eq("user_id",session.user.id).order("created_at",{ascending:false}).limit(2));
        list.textContent=items.length?"":"Você ainda não salvou conversas.";
        for(const item of items) {
          const entry=document.createElement("details"),title=document.createElement("summary");
          title.textContent=item.title;entry.append(title);
          for(const message of item.messages){const line=document.createElement("p");line.textContent=(message.role==="user"?"Você: ":"Cosmo: ")+message.text;entry.append(line);}
          list.append(entry);
        }
      }catch(error){list.textContent=error.message;}
    };
    controls.append(save,history);chat.prepend(controls);
  }
  window.PortalPublications = { list };
  document.addEventListener("DOMContentLoaded",async () => {
    showUnlockPublications().catch(console.error);
    const session = await window.SmartPortal.ready.catch(() => null);
    if (!session) return;
    const profile = session.profile;
    for (const area of Object.keys(specs)) if (window.SmartPortal.canPublish(area,profile)) mount(area,session);
    mountChatHistory(session);
    const save = document.getElementById("saveChatContext");
    if (save) save.hidden = !window.SmartPortal.canPublish("cosmo",profile);
  });
})();
