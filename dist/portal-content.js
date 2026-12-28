(() => {
  const backend = window.SmartBackend;
  const bucket = "portal-publications";
  let cache;
  const specs = {
    keyboard: {route:"manuais", label:"Adicionar manual de teclado", pdf:true},
    technology: {route:"manuais-tecnologia", label:"Adicionar manual de tecnologia", pdf:true},
    "risk-map": {route:"mapa-risco", label:"Adicionar mapa de risco"},
    news: {route:"novidades", label:"Adicionar novidade"},
    cosmo: {route:"analista", label:"Configurar Cosmo", pdf:true},
  };
  const result = response => { if (response.error) throw response.error; return response.data; };
  function list() {
    if (!backend?.configured) return Promise.resolve([]);
    if (!cache) cache = (async () => {
      const records = result(await backend.client.from("portal_publications")
        .select("id,category,title,description,technology,object_path,created_at").order("created_at",{ascending:false}));
      return records.map(item => ({...item,createdAt:Date.parse(item.created_at),
        mime:["keyboard","technology"].includes(item.category) ? "application/pdf" : "",
        fileName:item.object_path.split("/").at(-1),
        url:backend.client.storage.from(bucket).getPublicUrl(item.object_path).data.publicUrl}));
    })().catch(error => { cache = null; throw error; });
    return cache;
  }
  async function addPublic(area,data,userId) {
    const file = data.get("file");
    const ext = {"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg","image/webp":"webp"}[file?.type];
    const acceptable = specs[area].pdf ? ext === "pdf" : ext && ext !== "pdf";
    if (!file?.size || !acceptable || file.size > 25 * 1024 * 1024) throw new Error("Escolha um arquivo do formato indicado de até 25 MB.");
    if (ext === "pdf" && await file.slice(0,5).text() !== "%PDF-") throw new Error("O arquivo selecionado não é um PDF válido.");
    const path = [area,userId,crypto.randomUUID() + "." + ext].join("/");
    const storage = backend.client.storage.from(bucket);
    result(await storage.upload(path,file,{contentType:file.type,upsert:false}));
    try {
      result(await backend.client.from("portal_publications").insert({
        category:area,title:data.get("title").trim(),description:data.get("description").trim(),
        technology:data.get("technology") || "",object_path:path
      }));
    } catch (error) {
      await storage.remove([path]);
      throw error;
    }
    cache = null;
    if (area === "keyboard") await renderManuals();
    else if (area === "technology") await renderTechnologyManuals();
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
      return text.trim().slice(0,40000);
    } finally { await task.destroy(); }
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
      } else if (/\.txt$/i.test(file.name)) context += "\n" + (await file.text()).slice(0,40000);
      else throw new Error("Escolha um PDF ou TXT.");
    }
    context = context.trim();
    if (context.length < 3) throw new Error("Escreva um contexto ou selecione um manual com texto.");
    const title = data.get("title").trim();
    const chunks = context.match(/[\s\S]{1,3500}/g);
    result(await backend.client.from("knowledge_entries").insert(chunks.map((answer,index) => ({
      title:chunks.length > 1 ? title + " · parte " + (index+1) : title,category:"Manual do Cosmo",answer,
    }))));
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
    if (area === "cosmo") section.prepend(toolbar); else if (anchor) anchor.after(toolbar); else section.prepend(toolbar);
    const dialog = document.createElement("dialog");
    dialog.className = "content-add-dialog ops-panel";
    const form = document.createElement("form");
    const context = area === "cosmo";
    form.innerHTML = '<div class="ops-actions content-add-heading"><h2>' + spec.label + '</h2><button type="button" class="ops-secondary" data-close>Fechar</button></div>' +
      (context ? '<p>Importe um manual com texto selecionável ou escreva uma orientação. Para salvar uma conversa, use o botão no próprio chat.</p>' : '') +
      '<label>Título<input name="title" minlength="2" maxlength="120" required /></label>' +
      (context ? '<label>Texto do contexto<textarea name="description" rows="5" maxlength="40000"></textarea></label>' : '<label>Descrição (opcional)<textarea name="description" rows="3" maxlength="1500"></textarea></label>') +
      (spec.pdf && !context ? '<label>Tecnologia<select name="technology" required></select></label>' : '') +
      '<label>' + (context ? 'Manual (opcional)' : 'Arquivo') + '<input type="file" name="file" accept="' +
      (context ? "application/pdf,.txt" : spec.pdf ? "application/pdf" : "image/png,image/jpeg,image/webp") + '"' + (context ? "" : " required") + ' /></label><p role="status" class="ops-status"></p><button type="submit">Salvar</button>';
    if (form.elements.technology) {
      const choices = area === "keyboard" ? technologies.filter(tech => !tech.choices) : softwareTechnologies;
      form.elements.technology.replaceChildren(...choices.map(tech => new Option(tech.name,tech.id)));
    }
    dialog.append(form);
    document.body.append(dialog);
    const notice = form.querySelector("[role=status]");
    form.querySelector("[data-close]").onclick = () => dialog.close();
    open.onclick = () => { notice.textContent = ""; dialog.showModal(); };
    form.addEventListener("submit",async event => {
      event.preventDefault();
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      notice.textContent = "Salvando…";
      try {
        const data = new FormData(form);
        if (context) await addContext(data); else await addPublic(area,data,session.user.id);
        form.reset();
        dialog.close();
        showToast(context ? "Contexto adicionado ao Cosmo." : "Material publicado.");
      } catch (error) { notice.textContent = error.message || "Não foi possível adicionar o material."; }
      finally { button.disabled = false; }
    });
    if (context && new URLSearchParams(location.search).get("configure") === "cosmo" && location.hash === "#analista") open.click();
  }
  window.PortalPublications = { list };
  document.addEventListener("DOMContentLoaded",async () => {
    const session = await window.SmartPortal.ready.catch(() => null);
    if (!session) return;
    const profile = session.profile;
    for (const area of Object.keys(specs)) if (window.SmartPortal.canPublish(area,profile)) mount(area,session);
    const save = document.getElementById("saveChatContext");
    if (save) save.hidden = !window.SmartPortal.canPublish("cosmo",profile);
  });
})();
