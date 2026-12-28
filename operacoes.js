(async () => {
  const get = id => document.getElementById(id);
  const status = get("status");
  const portal = window.SmartPortal;
  const db = window.SmartBackend.client;
  const message = text => { status.textContent = text; };
  const report = error => message(error?.message || "Não foi possível concluir a operação.");
  const unwrap = result => { if (result.error) throw result.error; return result.data; };
  const session = await portal.ready.catch(report);
  if (!session) {
    get("opsLogin").hidden = false;
    message("Entre no portal para usar a passagem de plantão.");
    return;
  }
  const { profile,user } = session;
  const access = get("accessForm");
  const passwordForm = get("passwordForm");
  const roles = Object.keys(portal.roleLabels).filter(role => profile.role === "admin" || ["operator","supervisor"].includes(role));
  const can = id => portal.permitted(id,profile);
  const settingsAllowed = ["bases","users","content"].some(can);
  const ids = ["inicio","register","received","history","settings","bases","users"];
  let bases;
  let users = [];
  let editing = null;
  let active = "";
  let historyRequest = 0;
  let directoryRequest = 0;

  function bind(id, handler) {
    get(id).addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = event.submitter || form.querySelector("button");
      submit.disabled = true;
      message("");
      try { await handler(new FormData(form),form); }
      catch (error) { report(error); }
      finally { submit.disabled = false; }
    });
  }
  const text = (tag,value) => {
    const el = document.createElement(tag);
    el.textContent = value;
    return el;
  };

  function cards(target, groups) {
    for (const group of groups) {
      if (!group.items.length) continue;
      const section = document.createElement("section");
      section.className = "ops-section";
      if (group.label) section.append(text("h2",group.label));
      const grid = document.createElement("div");
      grid.className = "ops-grid";
      for (const item of group.items) {
        const link = document.createElement("a");
        link.className = "ops-card";
        link.href = item.href;
        link.innerHTML = portal.icon(item.icon);
        const body = document.createElement("span");
        body.append(text("strong",item.label),text("small",item.description));
        link.append(body);
        grid.append(link);
      }
      section.append(grid);
      target.append(section);
    }
  }

  function fillBase(select, includeBlank = false) {
    const previous = select.value;
    const options = bases.map(({id,name}) => new Option(name,id));
    if (includeBlank) options.unshift(new Option("Sem base vinculada",""));
    select.replaceChildren(...options);
    if (options.some(option => option.value === previous)) select.value = previous;
  }

  async function loadBases() {
    if (!bases) bases = unwrap(await db.from("operation_bases").select("id,name").order("name"));
    fillBase(get("historyBase"));
    fillBase(get("handoverForm").elements.base);
    fillBase(access.elements.base,true);
    const items = bases.map(base => {
      const article = document.createElement("article");
      article.append(text("strong",base.name));
      return article;
    });
    get("baseList").replaceChildren(...items);
  }

  async function loadHistory() {
    const request = ++historyRequest;
    const base = get("historyBase").value;
    const entries = get("entries");
    entries.textContent = base ? "Carregando…" : "Nenhuma base disponível para este acesso.";
    if (!base) return;
    let query = db.from("shift_handovers").select("shift,summary,pending,author_name,created_at")
      .eq("base_id",base).order("created_at",{ascending:false}).limit(100);
    if (active === "received") query = query.or("author_id.neq." + user.id + ",author_id.is.null");
    const records = unwrap(await query);
    if (request !== historyRequest || !["received","history"].includes(active)) return;
    entries.textContent = records.length ? "" : "Ainda não há passagens nesta base.";
    for (const record of records) {
      const article = document.createElement("article");
      article.append(text("strong",record.shift + " · " + record.author_name),
        text("small",new Date(record.created_at).toLocaleString("pt-BR")),text("p",record.summary));
      if (record.pending) article.append(text("p","Pendências: " + record.pending));
      entries.append(article);
    }
  }

  function renderOptions(role, selected) {
    const options = get("tabOptions");
    options.replaceChildren();
    for (const item of portal.catalog.filter(item => portal.available(item.id,role))) {
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.name = "tabs";
      check.value = item.id;
      check.checked = selected.includes(item.id);
      label.append(check,document.createTextNode(item.label));
      options.append(label);
    }
    access.elements.base.required = ["operator","supervisor"].includes(role);
  }
  function openUser(target = null) {
    editing = target;
    const fields = access.elements;
    const role = target?.role || "operator";
    access.reset();
    passwordForm.reset();
    fields.name.value = target?.name || "";
    fields.email.value = target?.email || "";
    fields.email.disabled = Boolean(target);
    fields.password.required = !target;
    fields.password.disabled = Boolean(target);
    fields.role.value = role;
    fields.base.value = target?.base_id || "";
    get("initialPassword").hidden = Boolean(target);
    passwordForm.hidden = !target;
    get("newUser").hidden = !target;
    get("userFormTitle").textContent = target ? "Editar usuário" : "Criar usuário";
    get("userSave").textContent = target ? "Salvar permissões" : "Criar usuário";
    const preset = target || { role, portal_tabs:["register","history"], tabs_configured:false };
    renderOptions(role,portal.catalog.filter(item => portal.permitted(item.id,preset)).map(item => item.id));
  }
  function renderUsers() {
    const term = get("userSearch").value.trim().toLocaleLowerCase("pt-BR");
    const directory = get("userDirectory");
    directory.replaceChildren();
    const results = users.filter(account => (account.name + " " + account.email).toLocaleLowerCase("pt-BR").includes(term));
    if (!results.length) directory.append(text("p","Nenhum usuário encontrado."));
    for (const account of results) {
      const article = document.createElement("article");
      article.append(text("strong",account.name),text("small",account.email + " · " + portal.roleLabels[account.role]));
      const button = text("button",account.id === user.id ? "Sua conta" : "Editar acesso");
      button.type = "button";
      button.className = "ops-secondary";
      button.disabled = account.id === user.id;
      button.onclick = () => { openUser(account); get("userFormTitle").scrollIntoView({block:"nearest"}); };
      article.append(button);
      directory.append(article);
    }
  }
  async function loadUsers() {
    const request = ++directoryRequest;
    const { users: accounts } = await window.SmartBackend.createUser({ action:"list" });
    if (request !== directoryRequest) return;
    users = accounts;
    renderUsers();
  }

  async function renderRoute() {
    ++historyRequest;
    const requested = location.hash.slice(1);
    let id = ids.includes(requested) ? requested : "inicio";
    if (id === "settings" ? !settingsAllowed : id !== "inicio" && !can(id)) id = "inicio";
    if (id !== requested) history.replaceState(null,"","#" + id);
    active = id;
    const item = portal.catalog.find(item => item.id === id);
    const title = item?.label || (id === "settings" ? "Configurações de abas" : "Início");
    get("viewTitle").textContent = title;
    get("viewDescription").textContent = item?.description || (id === "settings" ? "Gerencie as áreas disponíveis no portal." : "Olá, " + profile.name + ". Acesse as áreas disponíveis para sua conta.");
    document.title = title + " | Portal SmartTech";
    get("viewIcon").innerHTML = portal.icon(item?.icon || (id === "settings" ? "settings" : "home"));
    get("viewIcon").hidden = false;
    get("opsBack").hidden = id === "inicio";
    message("");
    get("views").hidden = false;
    document.querySelectorAll("[data-view]").forEach(view => { view.hidden = !view.dataset.view.split(" ").includes(id); });
    if (["inicio","settings"].includes(id)) return;
    await loadBases();
    if (active !== id) return;
    if (["received","history"].includes(id)) await loadHistory();
    if (id === "users") await loadUsers();
  }

  cards(get("homeCards"), [
    ...portal.groups.slice(0,3).map(group => ({ ...group,items:group.items.filter(item => can(item.id)) })),
    { label:"Suporte",items:portal.catalog.filter(item => item.id === "analista" && can(item.id)) },
    { label:"Configurações",items:portal.groups.at(-1).items.filter(item => can(item.id)) },
  ]);
  const contentSettings = [
    ["contexts","Contextos do Cosmo","Contextos usados pelo assistente."],
    ["files","Arquivos","Importe documentos para o Cosmo."],
    ["manuals","Manuais","Gerencie os materiais dos equipamentos."],
    ["risk-maps","Mapas de risco","Publique e organize mapas."],
    ["news","Novidades","Publique comunicados do portal."],
    ["suggestions","Sugestões","Acompanhe as sugestões enviadas."],
    ["nvidia","NVIDIA API","Consulte a configuração do Cosmo."],
  ].map(([section,label,description]) => ({label,description,icon:"settings",href:"admin.html?section=" + section + "#settings"}));
  cards(get("settingsCards"), [
    { label:"Acessos e operação",items:portal.groups.at(-1).items.filter(item => item.id !== "content" && can(item.id)) },
    { label:"Conteúdo e ferramentas",items:can("content") ? contentSettings : [] },
  ]);
  get("historyBase").onchange = () => loadHistory().catch(report);
  if (can("register")) bind("handoverForm",async (data,form) => {
    unwrap(await db.from("shift_handovers").insert({
      base_id:data.get("base"),shift:data.get("shift"),summary:data.get("summary").trim(),pending:data.get("pending").trim()
    }));
    form.elements.summary.value = "";
    form.elements.pending.value = "";
    message("Passagem de plantão registrada.");
  });
  if (can("bases")) bind("baseForm",async (data,form) => {
    unwrap(await db.from("operation_bases").insert({name:data.get("name").trim()}));
    form.reset();
    bases = null;
    await loadBases();
    message("Base cadastrada.");
  });
  if (can("users")) {
    access.elements.role.replaceChildren(...roles.map(role => new Option(portal.roleLabels[role],role)));
    access.elements.role.onchange = () => {
      const data = new FormData(access);
      renderOptions(data.get("role"),data.getAll("tabs"));
    };
    get("newUser").onclick = () => openUser();
    get("userSearch").oninput = renderUsers;
    openUser();
    bind("accessForm",async data => {
      const target = editing;
      let baseId = data.get("base") || null;
      if (["operator","supervisor"].includes(data.get("role")) && !baseId) throw new Error("Cadastre uma base em Configurações de abas e selecione-a para este acesso.");
      await window.SmartBackend.createUser({
        action:target ? "update" : "create", id:target?.id, name:data.get("name"),email:data.get("email"),
        password:data.get("password"),role:data.get("role"),baseId,tabs:data.getAll("tabs"),
      });
      message(target ? "Permissões atualizadas." : "Usuário criado.");
      await loadUsers();
      openUser(target ? users.find(account => account.id === target.id) : null);
    });
    bind("passwordForm",async (data,form) => {
      if (!editing) return;
      await window.SmartBackend.createUser({ action:"password",id:editing.id,password:data.get("password") });
      form.reset();
      message("Senha redefinida.");
    });
  }
  addEventListener("hashchange", () => renderRoute().catch(report));
  await renderRoute();
})().catch(error => {
  document.getElementById("status").textContent = error?.message || "Falha ao carregar a operação.";
});
