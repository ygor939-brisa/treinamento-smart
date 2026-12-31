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
    const pending = await portal.current.catch(() => null);
    location.replace(pending?.profile.must_change_password ? "admin-login.html#nova-senha" : "admin-login.html");
    return;
  }
  const { profile,user } = session;
  const access = get("accessForm");
  const passwordForm = get("passwordForm");
  const roles = Object.keys(portal.roleLabels).filter(role => profile.role === "admin" || ["operator","supervisor"].includes(role));
  const can = id => portal.permitted(id,profile);
  const settingsAllowed = ["bases","users"].some(can);
  const management = ["faltas","faltas-geral","extras","trocas","gestao-dashboard"];
  const ids = ["inicio","register","received","history","settings","bases","users","espelhamento","sugestoes-recebidas","anotacoes",...management];
  let bases;
  let users = [];
  let shifts = [];
  const canAdd = area => portal.canPublish(area,profile);
  const entryForm = get("handoverForm");
  let editingHandover = null;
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
  function addVehicle(vehicle = {}) {
    const container = get("handoverVehicles");
    if (container.childElementCount >= 50) { message("O limite é de 50 veículos por passagem."); return; }
    const row = document.createElement("div");
    row.className = "ops-form-grid handover-vehicle";
    row.innerHTML = '<label>Placa<input name="plate" required minlength="7" maxlength="8" placeholder="ABC1D23" /></label><label>Transportadora<input name="carrier" required minlength="2" maxlength="120" /></label><label>SM (opcional)<input name="sm" maxlength="40" /></label><label>Resumo breve<input name="vehicleSummary" maxlength="500" /></label><button class="ops-secondary" type="button">Remover</button>';
    row.querySelector("[name=plate]").value = vehicle.plate || "";
    row.querySelector("[name=carrier]").value = vehicle.carrier || "";
    row.querySelector("[name=sm]").value = vehicle.sm || "";
    row.querySelector("[name=vehicleSummary]").value = vehicle.summary || "";
    row.querySelector("button").onclick = () => row.remove();
    container.append(row);
    row.querySelector("input").focus();
  }
  const vehicleDialog = document.createElement("dialog");
  vehicleDialog.className = "ops-panel content-add-dialog";
  vehicleDialog.innerHTML = '<div class="ops-dialog-header"><h2>Inserir veículo na passagem</h2><button type="button" class="ops-close" aria-label="Fechar">×</button></div><form><label>Placa<input name="plate" required maxlength="8" pattern="[A-Za-z]{3}-?[0-9][A-Za-z0-9][0-9]{2}" placeholder="ABC1D23"></label><label>Transportadora<input name="carrier" required minlength="2" maxlength="120"></label><label>SM (opcional)<input name="sm" maxlength="40"></label><label>Resumo<textarea name="summary" maxlength="500" rows="3"></textarea></label><div class="ops-actions"><button type="submit">Adicionar à passagem</button></div></form>';
  document.body.append(vehicleDialog);
  const vehicleForm=vehicleDialog.querySelector("form");

  vehicleForm.onsubmit=event=>{
    event.preventDefault();
    const data=new FormData(vehicleForm);
    vehicleDialog.close();
    addVehicle({plate:data.get("plate").trim().toUpperCase(),carrier:data.get("carrier").trim(),sm:data.get("sm").trim(),summary:data.get("summary").trim()});
  };
  vehicleDialog.querySelector(".ops-close").onclick = () => vehicleDialog.close();
  get("addHandoverVehicle").onclick = () => {vehicleForm.reset();vehicleDialog.showModal();};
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
    fillBase(get("historyBase"),{includeArchived:true,includeBlank:true});
    get("historyBase").options[0].textContent = "Todas as bases";
    fillBase(entryForm.elements.base);
    fillBase(access.elements.base,{includeBlank:true});
    if (can("bases")) renderCatalog("baseList",bases,"operation_bases","base",() => loadBases(true));
    const multi = access.elements.extraBases;
    const selected = new Set([...multi.selectedOptions].map(option=>option.value));
    multi.replaceChildren(...bases.filter(base=>!base.archived_at).map(base=>new Option(base.name,base.id,false,selected.has(base.id))));
  }

  const formatHandoverDate = value => new Date(value).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
  let historyPage=0;
  const pageSize=10;
  async function loadHistory() {
    const request = ++historyRequest;
    const mode = active;
    const baseSelect = get("historyBase");
    const base = baseSelect.value;
    const date = get("historyDate").value;
    const shift = get("historyShift").value;
    const entries = get("entries");
    const pagination = get("handoverPages");
    pagination.hidden=true;
    get("handoverExports").replaceChildren();
    entries.textContent="Carregando…";
    const buildingQuery = () => {
      let query=mode==="received" ? db.rpc("list_received_handovers") :
        db.from("shift_handovers").select("id,base_id,shift_id,shift,summary,pending,author_id,author_name,created_at,vehicles",{count:"exact"});
      if(base) query=query.eq("base_id",base);
      if(shift) query=query.eq("shift_id",shift);
      if(date) {
        const start=new Date(date+"T00:00:00-03:00");
        query=query.gte("created_at",start.toISOString()).lt("created_at",new Date(+start+86400000).toISOString());
      }
      return query.order("created_at",{ascending:false}).order("id",{ascending:false});
    };
    if (mode==="received" && !base) {
      const results=unwrap(await db.rpc("list_received_handovers").select("base_id,base_name"));
      if (request!==historyRequest) return;
      const options=new Map([...baseSelect.options].map(option=>[option.value,option.textContent]));
      for(const record of results) options.set(record.base_id,record.base_name);
      baseSelect.replaceChildren(...[...options].map(([id,name])=>new Option(name,id)));
    }
    const offset=historyPage*pageSize;
    const response=await buildingQuery().range(offset,offset+pageSize-(mode==="history"?1:0));
    const records=unwrap(response);
    if (request!==historyRequest || active!==mode) return;
    const more=mode==="history" ? offset+pageSize < response.count : records.length > pageSize;
    const visible=records.slice(0,pageSize);
    pagination.hidden=!more && historyPage===0;
    get("handoverPrevious").disabled=historyPage===0;
    get("handoverNext").disabled=!more;
    get("handoverPageNumber").textContent="Página "+(historyPage+1);
    entries.textContent=visible.length ? "" : "Nenhuma passagem encontrada.";
    const baseName=record=>record.base_name || bases.find(base=>base.id===record.base_id)?.name || "Base registrada";
    function exportRows(rows) {
      return [["Data e hora","Base","Plantão","Autor","Informações do plantão","Pendências","Placa","SM","Transportadora","Resumo do veículo"],
        ...rows.flatMap(record=>(record.vehicles?.length?record.vehicles:[{}]).map(vehicle=>[
          formatHandoverDate(record.created_at),baseName(record),record.shift,record.author_name,record.summary,record.pending,
          vehicle.plate || "",vehicle.sm || "",vehicle.carrier || "",vehicle.summary || ""
        ]))];
    }
    if(visible.length) window.SmartExport.mount(get("handoverExports"),"Passagens de plantão",async()=>{
      const rows=[];
      for(let start=0;;start+=500){
        const page=unwrap(await buildingQuery().range(start,start+499));
        rows.push(...page);
        if(page.length<500)break;
      }
      return exportRows(rows);
    });
    for (const record of visible) {
      const article = document.createElement("article");
      article.append(text("strong",record.shift + " · " + record.author_name),
        text("small",new Date(record.created_at).toLocaleString("pt-BR")),text("p",record.summary));
      const details = document.createElement("dialog");
      details.className = "ops-panel content-add-dialog";
      details.append(...article.childNodes);
      if (record.vehicles?.length) {
        const list = document.createElement("ul");
        for (const vehicle of record.vehicles) list.append(text("li",[vehicle.plate,vehicle.sm && "SM "+vehicle.sm,vehicle.carrier,vehicle.summary].filter(Boolean).join(" · ")));
        details.append(list);
      }
      if (record.pending) details.append(text("p","Pendências: " + record.pending));
      const exports=document.createElement("div");exports.className="ops-actions";
      window.SmartExport.mount(exports,"Passagem de plantão",()=>exportRows([record]));details.append(exports);
      const close=text("button","×");close.type="button";close.className="ops-close";
      close.setAttribute("aria-label","Fechar");close.onclick=()=>details.close();details.prepend(close);
      const open=text("button",record.shift+" · Ver passagem");open.className="ops-secondary";open.onclick=()=>details.showModal();
      if (["admin","coordinator","supervisor"].includes(profile.role) || (record.author_id===user.id && Date.now()-Date.parse(record.created_at)<=7200000)) {
        const edit=text("button","Editar passagem");edit.className="ops-secondary";
        edit.onclick=()=>{
          details.close();editingHandover=record;
          entryForm.elements.summary.value=record.summary;
          entryForm.elements.pending.value=record.pending;
          get("handoverVehicles").replaceChildren();
          for (const vehicle of record.vehicles || []) addVehicle(vehicle);
          location.hash="register";
        };
        details.append(edit);
      }
      article.append(text("small",baseName(record)+" · "+formatHandoverDate(record.created_at)),open,details);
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
    const labels = {unlock:"Adicionar materiais de desbloqueio",keyboard:"Adicionar manuais de teclado",technology:"Adicionar manuais de tecnologia","risk-map":"Adicionar mapas de risco",news:"Adicionar novidades",cosmo:"Configurar Cosmo e salvar conversas",shifts:"Cadastrar plantões"};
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
    for (const option of fields.extraBases.options) option.selected = target?.extra_base_ids?.includes(option.value) || false;
    fields.staffShift.replaceChildren(new Option("Sem plantão",""),...shifts.filter(shift=>!shift.archived_at).map(shift=>new Option(shift.name,shift.id)));
    fields.staffShift.value = target?.shift_id || "";
    get("initialPassword").hidden = Boolean(target);
    passwordForm.hidden = !target;
    get("newUser").hidden = true;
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
      const actions = document.createElement("div");
      actions.className = "ops-actions";
      if (account.id !== user.id) {
        const addAction = (symbol,label,action) => {
          const button = text("button",symbol+" "+label);
          button.type="button"; button.className="ops-secondary"; button.onclick=action; actions.append(button);
        };
        addAction("✎","Editar",()=>{ openUser(account);access.hidden=false;passwordForm.hidden=true;get("userEditor").showModal(); });
        addAction("⚿","Redefinir senha",()=>{ openUser(account);access.hidden=true;passwordForm.hidden=false;get("userFormTitle").textContent="Senha temporária";get("userEditor").showModal(); });
        addAction("×","Excluir",async()=> {
          if (!confirm("Excluir a conta de "+account.name+"?")) return;
          try { await window.SmartBackend.createUser({action:"delete",id:account.id}); await loadUsers(); message("Usuário excluído."); } catch(error) { report(error); }
        });
      }
      article.append(actions);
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
    if (id === "settings" ? !settingsAllowed : id !== "inicio" && !can(id) && !(id==="register" && editingHandover)) id = "inicio";
    if (id !== requested) history.replaceState(null,"","#" + id);
    active = id;
    if (id !== "register") { editingHandover=null;entryForm.reset();get("handoverVehicles").replaceChildren(); }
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
    if (id === "espelhamento") return;
    if (id === "anotacoes") { await window.mountPersonalNotes(get("personalNotes")); return; }
    if (id === "sugestoes-recebidas") { await renderSuggestions(); return; }
    if (management.includes(id)) { await window.renderSmartManagement(id,get("managementView"),session); return; }
    await loadBases();
    if (active !== id) return;
    if (["received","history"].includes(id)) {
      await loadShifts();
      if (active!==id) return;
      historyPage=0;
      get("historyDate").value="";
      get("historyShift").replaceChildren(new Option("Todos os plantões",""),...shifts.map(shift=>new Option(shift.name,shift.id)));
      get("historyBase").value="";
      await loadHistory();
    }
    if (id === "register" || id === "bases") await loadShifts();
    if (id === "register") {
      entryForm.elements.base.disabled=Boolean(editingHandover);
      entryForm.elements.shift.disabled=Boolean(editingHandover);
      if (editingHandover) {
        entryForm.elements.base.replaceChildren(new Option(bases.find(b=>b.id===editingHandover.base_id)?.name || "Base registrada",editingHandover.base_id));
        entryForm.elements.shift.replaceChildren(new Option(editingHandover.shift,editingHandover.shift_id || ""));
      }
    }
    if (id === "users") { await loadShifts(); await loadUsers(); }
  }

  cards(get("homeCards"), [
    ...portal.groups.slice(0,-1).map(group => ({ ...group,items:group.items.filter(item => can(item.id)) })),
    { label:"Suporte",items:[
      ...portal.catalog.filter(item => item.id === "analista" && can(item.id)),
      ...(canAdd("cosmo") ? [{label:"Configuração do Cosmo",icon:"settings",description:"Adicione manuais e orientações ao assistente.",href:"index.html#cosmo-config"}] : []),
    ] },
    { label:"Configurações",items:portal.groups.at(-1).items.filter(item => can(item.id)) },
  ]);
  cards(get("settingsCards"), [{items:portal.groups.at(-1).items.filter(item => can(item.id))}]);
  for (const id of ["historyBase","historyDate","historyShift"]) get(id).onchange=()=>{
    historyPage=0;loadHistory().catch(report);
  };
  get("handoverPrevious").onclick=()=>{historyPage=Math.max(0,historyPage-1);loadHistory().catch(report);};
  get("handoverNext").onclick=()=>{historyPage++;loadHistory().catch(report);};
  let receivedTimer;
  function tickReceived() {
    clearInterval(receivedTimer);
    receivedTimer=setInterval(()=>{
      if (active==="received" && document.visibilityState==="visible" && !get("entries").querySelector("dialog[open]")) loadHistory().catch(report);
    },60000);
  }
  tickReceived();
  async function renderSuggestions() {
    const list=get("receivedSuggestions");
    list.textContent="Carregando…";
    const suggestions=await window.SmartBackend.listSuggestions();
    list.textContent=suggestions.length?"":"Nenhuma sugestão recebida.";
    for(const item of suggestions){
      const entry=document.createElement("article");
      entry.append(text("strong",(item.account_name || item.name)+" · "+item.type),text("small",formatHandoverDate(item.created_at)),text("p",item.description));
      list.append(entry);
    }
  }
  bind("handoverForm",async (data,form) => {
    const carriers = data.getAll("carrier");
    const summaries = data.getAll("vehicleSummary");
    const sms = data.getAll("sm");
    const vehicles = data.getAll("plate").map((plate,index) => ({plate:plate.trim().toUpperCase().replace(/-/g,""),carrier:carriers[index].trim(),summary:summaries[index].trim(),sm:sms[index].trim()}));
    if (vehicles.some(vehicle => !/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(vehicle.plate))) throw new Error("Confira o formato das placas. Ex.: ABC1D23 ou ABC1234.");
    const values={vehicles,summary:data.get("summary").trim(),pending:data.get("pending").trim()};
    if (editingHandover) {
      unwrap(await db.from("shift_handovers").update(values).eq("id",editingHandover.id).select("id").single());
      location.hash=can("history")?"history":"received";
      return;
    }
    unwrap(await db.from("shift_handovers").insert({base_id:data.get("base"),shift_id:data.get("shift"),...values}));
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
    get("showCreateUser").onclick = () => { openUser();access.hidden=false;get("userEditor").showModal(); };
    get("closeUserEditor").onclick = () => get("userEditor").close();
    get("userSearch").oninput = renderUsers;
    openUser();
    bind("accessForm",async data => {
      const target = editing;
      let baseId = data.get("base") || null;
      if (["operator","supervisor"].includes(data.get("role")) && !baseId) throw new Error("Cadastre uma base em Configurações de abas e selecione-a para este acesso.");
      await window.SmartBackend.createUser({
        action:target ? "update" : "create", id:target?.id, name:data.get("name"),email:data.get("email"),
        password:data.get("password"),role:data.get("role"),baseId,extraBaseIds:data.getAll("extraBases"),shiftId:data.get("staffShift") || null,tabs:data.getAll("tabs"),actions:data.getAll("actions"),
      });
      message(target ? "Permissões atualizadas." : "Usuário criado.");
      await loadUsers();
      get("userEditor").close();
    });
    bind("passwordForm",async (data,form) => {
      if (!editing) return;
      await window.SmartBackend.createUser({ action:"password",id:editing.id,password:data.get("password") });
      form.reset();
      get("userEditor").close();
      message("Senha temporária definida. O usuário deverá trocá-la ao entrar.");
    });
  }
  addEventListener("hashchange", () => renderRoute().catch(report));
  await renderRoute();
})().catch(error => {
  document.getElementById("status").textContent = error?.message || "Falha ao carregar a operação.";
});
