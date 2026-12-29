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
  const settingsAllowed = ["bases","users"].some(can);
  const ids = ["inicio","register","received","history","settings","bases","users"];
  let bases;
  let users = [];
  let shifts = [];
  const canAdd = area => portal.canPublish(area,profile);
  const entryForm = get("handoverForm");
  const shiftSelect = entryForm.elements.shift;
  async function loadShifts() {
    shifts = unwrap(await db.from("operation_shifts").select("id,name,archived_at").order("name"));
    const selected = shiftSelect.value;
    const available = shifts.filter(shift => !shift.archived_at);
    shiftSelect.replaceChildren(new Option(available.length ? "Selecione o plantão" : "Nenhum plantão cadastrado",""),
      ...available.map(shift => new Option(shift.name,shift.id)));
    if (available.some(shift => shift.id === selected)) shiftSelect.value = selected;
    if (canAdd("shifts")) renderCatalog("shiftList",shifts,"operation_shifts","plantão",loadShifts);
  }
  get("addHandoverVehicle").onclick = () => {
    const container = get("handoverVehicles");
    if (container.childElementCount >= 50) { message("O limite é de 50 veículos por passagem."); return; }
    const row = document.createElement("div");
    row.className = "ops-form-grid handover-vehicle";
    row.innerHTML = '<label>Placa<input name="plate" required minlength="7" maxlength="8" placeholder="ABC1D23" /></label><label>Transportadora<input name="carrier" required minlength="2" maxlength="120" /></label><label>Resumo breve<input name="vehicleSummary" maxlength="500" /></label><button class="ops-secondary" type="button">Remover</button>';
    row.querySelector("button").onclick = () => row.remove();
    container.append(row);
    row.querySelector("input").focus();
  };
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

  function fillBase(select,{includeBlank = false, includeArchived = false} = {}) {
    const previous = select.value;
    const available = includeArchived ? bases : bases.filter(base => !base.archived_at);
    const options = available.map(({id,name,archived_at}) => new Option(archived_at ? name + " (arquivada)" : name,id));
    if (includeBlank) options.unshift(new Option("Sem base vinculada",""));
    select.replaceChildren(...options);
    if (options.some(option => option.value === previous)) select.value = previous;
  }

  function renderCatalog(targetId,items,table,label,reload) {
    const target = get(targetId);
    target.replaceChildren();
    if (!items.length) target.append(text("p","Nenhum item cadastrado."));
    for (const item of items) {
      const row = document.createElement("article");
      const actions = document.createElement("div");
      actions.className = "ops-actions";
      row.append(text("strong",item.name),actions);
      if (item.archived_at) row.insertBefore(text("small","Arquivado · disponível no histórico"),actions);

      async function update(values) {
        unwrap(await db.from(table).update(values).eq("id",item.id).select("id").single());
        await reload();
      }
      const edit = text("button","Editar");
      const archive = text("button",item.archived_at ? "Restaurar" : "Excluir");
      for (const button of [edit,archive]) {
        button.type = "button";
        button.className = "ops-secondary";
      }
      if (!item.archived_at) actions.append(edit);
      actions.append(archive);

      edit.onclick = () => {
        const form = document.createElement("form");
        const labelElement = text("label","Novo nome");
        const field = document.createElement("input");
        field.value = item.name;
        field.required = true;
        field.minLength = 2;
        field.maxLength = 80;
        labelElement.append(field);
        const controls = document.createElement("div");
        controls.className = "ops-actions";
        const save = text("button","Salvar nome");
        const cancel = text("button","Cancelar");
        cancel.type = "button";
        cancel.className = "ops-secondary";
        controls.append(save,cancel);
        form.append(labelElement,controls);
        row.replaceChildren(form);
        field.focus();
        cancel.onclick = () => { renderCatalog(targetId,items,table,label,reload); };
        form.onsubmit = async event => {
          event.preventDefault();
          save.disabled = true;
          try { await update({name:field.value.trim()}); message("Nome atualizado."); }
          catch (error) { report(error); save.disabled = false; }
        };
      };
      archive.onclick = async () => {
        const restore = Boolean(item.archived_at);
        if (!restore && !confirm('Excluir "' + item.name + '" da lista de ' + (label === "base" ? "bases" : "plantões") + ' disponíveis? O histórico será preservado.')) return;
        archive.disabled = true;
        try { await update({archived_at:restore ? null : new Date().toISOString()}); message(restore ? "Item restaurado." : "Item retirado da lista de novos registros."); }
        catch (error) { report(error); archive.disabled = false; }
      };
      target.append(row);
    }
  }

  async function loadBases(refresh = false) {
    if (!bases || refresh) bases = unwrap(await db.from("operation_bases").select("id,name,archived_at").order("name"));
    fillBase(get("historyBase"),{includeArchived:true});
    fillBase(entryForm.elements.base);
    fillBase(access.elements.base,{includeBlank:true});
    if (can("bases")) renderCatalog("baseList",bases,"operation_bases","base",() => loadBases(true));
  }

  async function loadHistory() {
    const request = ++historyRequest;
    const base = get("historyBase").value;
    const entries = get("entries");
    entries.textContent = base ? "Carregando…" : "Nenhuma base disponível para este acesso.";
    if (!base) return;
    let query = db.from("shift_handovers").select("shift,summary,pending,author_name,created_at,vehicles")
      .eq("base_id",base).order("created_at",{ascending:false}).limit(100);
    if (active === "received") query = query.or("author_id.neq." + user.id + ",author_id.is.null");
    const records = unwrap(await query);
    if (request !== historyRequest || !["received","history"].includes(active)) return;
    entries.textContent = records.length ? "" : "Ainda não há passagens nesta base.";
    for (const record of records) {
      const article = document.createElement("article");
      article.append(text("strong",record.shift + " · " + record.author_name),
        text("small",new Date(record.created_at).toLocaleString("pt-BR")),text("p",record.summary));
      if (record.vehicles?.length) {
        const list = document.createElement("ul");
        for (const vehicle of record.vehicles) list.append(text("li",[vehicle.plate,vehicle.carrier,vehicle.summary].filter(Boolean).join(" · ")));
        article.append(list);
      }
      if (record.pending) article.append(text("p","Pendências: " + record.pending));
      entries.append(article);
    }
  }

  function renderOptions(role, selected, selectedActions = []) {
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
      check.onchange = () => {
        const data = new FormData(access);
        renderActions(role,data.getAll("tabs"),data.getAll("actions"));
      };
      options.append(label);
    }
    renderActions(role,selected,selectedActions);
    access.elements.base.required = ["operator","supervisor"].includes(role);
  }
  function renderActions(role,tabs,selected) {
    const labels = {keyboard:"Adicionar manuais de teclado",technology:"Adicionar manuais de tecnologia","risk-map":"Adicionar mapas de risco",news:"Adicionar novidades",cosmo:"Configurar Cosmo e salvar conversas",shifts:"Cadastrar plantões"};
    const container = get("actionOptions");
    container.replaceChildren();
    for (const [area,tab] of Object.entries(portal.actions)) {
      if (!portal.available(tab,role) || (area === "shifts" && !["admin","coordinator"].includes(role))) continue;
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.name = "actions";
      check.value = area;
      check.disabled = !tabs.includes(tab);
      check.checked = !check.disabled && selected.includes(area);
      label.append(check,document.createTextNode(labels[area]));
      container.append(label);
    }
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
    renderOptions(role,portal.catalog.filter(item => portal.permitted(item.id,preset)).map(item => item.id),Object.keys(portal.actions).filter(area => portal.canPublish(area,preset)));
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
    if (id === "register" || id === "bases") await loadShifts();
    if (id === "users") await loadUsers();
  }

  cards(get("homeCards"), [
    ...portal.groups.slice(0,3).map(group => ({ ...group,items:group.items.filter(item => can(item.id)) })),
    { label:"Suporte",items:[
      ...portal.catalog.filter(item => item.id === "analista" && can(item.id)),
      ...(canAdd("cosmo") ? [{label:"Configuração do Cosmo",icon:"settings",description:"Adicione manuais e orientações ao assistente.",href:"index.html?configure=cosmo#analista"}] : []),
    ] },
    { label:"Configurações",items:portal.groups.at(-1).items.filter(item => can(item.id)) },
  ]);
  cards(get("settingsCards"), [{items:portal.groups.at(-1).items.filter(item => can(item.id))}]);
  get("historyBase").onchange = () => loadHistory().catch(report);
  if (can("register")) bind("handoverForm",async (data,form) => {
    const carriers = data.getAll("carrier");
    const summaries = data.getAll("vehicleSummary");
    const vehicles = data.getAll("plate").map((plate,index) => ({plate:plate.trim().toUpperCase().replace(/-/g,""),carrier:carriers[index].trim(),summary:summaries[index].trim()}));
    if (vehicles.some(vehicle => !/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(vehicle.plate))) throw new Error("Confira o formato das placas. Ex.: ABC1D23 ou ABC1234.");
    unwrap(await db.from("shift_handovers").insert({
      base_id:data.get("base"),shift_id:data.get("shift"),vehicles,summary:data.get("summary").trim(),pending:data.get("pending").trim()
    }));
    get("handoverVehicles").replaceChildren();
    form.elements.summary.value = "";
    form.elements.pending.value = "";
    message("Passagem de plantão registrada.");
  });
  if (can("bases")) bind("baseForm",async (data,form) => {
    unwrap(await db.from("operation_bases").insert({name:data.get("name").trim()}));
    form.reset();
    await loadBases(true);
    message("Base cadastrada.");
  });
  get("shiftSettings").hidden = !canAdd("shifts");
  if (canAdd("shifts")) bind("shiftForm",async (data,form) => {
    unwrap(await db.from("operation_shifts").insert({name:data.get("name").trim()}));
    form.elements.name.value = "";
    await loadShifts();
    message("Plantão cadastrado.");
  });
  if (can("users")) {
    access.elements.role.replaceChildren(...roles.map(role => new Option(portal.roleLabels[role],role)));
    access.elements.role.onchange = () => {
      const data = new FormData(access);
      renderOptions(data.get("role"),data.getAll("tabs"),data.getAll("actions"));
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
        password:data.get("password"),role:data.get("role"),baseId,tabs:data.getAll("tabs"),actions:data.getAll("actions"),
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
