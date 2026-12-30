window.renderSmartManagement = async (view, target, session) => {
  const db = window.SmartBackend.client;
  const {profile,user} = session;
  const manager = ["admin","coordinator"].includes(profile.role);
  const dashboard = view === "gestao-dashboard";
  let kind = view === "faltas-geral" || dashboard ? "faltas" : view;
  let editing = null;
  let records = [];
  let sequence = 0;
  let selectedPeriod = "";
  const fixedShift = view === "faltas";
  const writable = !dashboard && (view !== "faltas-geral" || manager);
  const unwrap = ({data,error}) => { if (error) throw error; return data; };
  const make = (tag,text) => { const node = document.createElement(tag);node.textContent=text;return node; };
  const format = date => new Date(date).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
  target.innerHTML = '<section class="ops-panel"><div class="management-toolbar"><div data-kind hidden class="management-switch" role="group" aria-label="Indicador"><button type="button" data-kind-value="faltas" aria-pressed="true">Faltas</button><button type="button" data-kind-value="extras" aria-pressed="false">Extras</button></div><button type="button" data-mode="new" hidden></button><div class="ops-actions" data-export></div></div><p role="status">Carregando dados…</p><div class="ops-form-grid"><label>Nome<input name="search" type="search"></label><label>Data<input name="date" type="date"></label><label>Plantão<select name="filterShift"></select></label></div><div data-metrics class="ops-grid management-metrics"></div><div data-charts class="management-charts"></div><div data-records class="ops-list"></div></section><dialog class="ops-panel content-add-dialog"><div class="ops-dialog-header"><h2 data-title></h2><button type="button" class="ops-close" aria-label="Fechar" data-close>×</button></div><div data-detail></div><form hidden><div class="ops-form-grid"><label>Nome do operador<input name="operator_name" minlength="2" maxlength="100" required></label><label>Plantão<select name="shift_id" required></select></label><label>Data e hora<input type="datetime-local" name="event_at" required></label></div><fieldset data-absence hidden><legend>Detalhes da falta</legend><div class="ops-form-grid"><label>Quantidade<input name="quantity" type="number" min="1" max="365" value="1"></label><label>Comunicação<select name="communicated"><option value="true">Comunicada</option><option value="false">Não comunicada</option></select></label></div><label>Motivo<textarea name="reason" maxlength="2000" rows="3"></textarea></label></fieldset><fieldset data-swap hidden><legend>Com quem foi feita a troca</legend><div class="ops-form-grid"><label>Nome<input name="partner_name" maxlength="100"></label><label>Plantão<select name="partner_shift_id"></select></label><label>Data e hora<input type="datetime-local" name="partner_at"></label></div></fieldset><p data-error role="status"></p><button>Salvar registro</button></form></dialog>';
  const q = selector => target.querySelector(selector);
  const status = q("[role=status]"), dialog = q("dialog"), form = q("form");
  const search = q("[name=search]"), date = q("[name=date]"), filter = q("[name=filterShift]");
  const show = (id,value) => { q(id).hidden = !value; };
  const shifts = unwrap(await db.from("operation_shifts").select("id,name,archived_at").order("name"));
  if (!dialog.isConnected) return;
  const fill = (select, first) => select.replaceChildren(new Option(first,""),...shifts.map(s=>new Option(s.name,s.id)));
  const shiftName = id => shifts.find(s=>s.id===id)?.name || "Plantão";
  fill(filter,"Todos os plantões");
  for (const name of ["shift_id","partner_shift_id"]) fill(form.elements[name],"Selecione");
  show("[data-mode=new]",writable);
  const addLabel = {faltas:"Incluir falta",extras:"Incluir extra",trocas:"Incluir troca"};
  q("[data-mode=new]").textContent = addLabel[kind] || "";
  show("[data-kind]",dashboard);
  q("[data-close]").onclick=()=>dialog.close();
  function canEdit(row) {
    return manager || (writable && row.author_id===user.id && Date.now()-Date.parse(row.created_at) <= (row.kind==="trocas"?48:24)*3600000);
  }
  const local = date => date ? new Date(Date.parse(date)-10800000).toISOString().slice(0,16) : "";
  function open(row, change = false) {
    editing = row;
    q("[data-title]").textContent = change ? (row ? "Editar registro" : addLabel[kind]) : row.operator_name;
    const detail = q("[data-detail]");
    detail.replaceChildren();
    detail.hidden=change;
    form.hidden=!change;
    q("[data-error]").textContent="";
    if (change) {
      form.reset();
      const selectedKind = row?.kind || kind;
      const isAbsence = selectedKind === "faltas", isSwap=selectedKind === "trocas";
      show("[data-absence]",isAbsence); show("[data-swap]",isSwap);
      form.elements.reason.required=isAbsence;
      for(const name of ["partner_name","partner_shift_id","partner_at"]) form.elements[name].required=isSwap;
      form.elements.shift_id.disabled=fixedShift;
      for (const name of ["operator_name","shift_id","quantity","communicated","reason","partner_name","partner_shift_id"]) if(row?.[name]!=null) form.elements[name].value=String(row[name]);
      if(fixedShift) form.elements.shift_id.value=profile.shift_id || "";
      form.elements.event_at.value=local(row?.event_at);
      form.elements.partner_at.value=local(row?.partner_at);
    } else {
      const lines = [shiftName(row.shift_id),format(row.event_at)];
      if(row.kind==="faltas") lines.push("Quantidade: "+row.quantity,row.communicated?"Falta comunicada":"Falta não comunicada",row.reason);
      if(row.partner_name) lines.push("Troca com "+row.partner_name,shiftName(row.partner_shift_id),format(row.partner_at));
      for(const line of lines) detail.append(make("p",line));
      if(canEdit(row)) {const edit=make("button","Editar");edit.onclick=()=>{dialog.close();open(row,true);};detail.append(edit);}
    }
    dialog.showModal();
  }
  function render() {
    const matching = records.filter(r => {
      const key = search.value.trim().toLowerCase();
      return (!key || [r.operator_name,r.partner_name].some(x=>x?.toLowerCase().includes(key))) &&
        (!date.value || [r.event_at,r.partner_at].some(x=>x && local(x).slice(0,10)===date.value)) &&
        (!filter.value || r.shift_id===filter.value || r.partner_shift_id===filter.value);
    });
    let filtered = matching;
    const metrics=q("[data-metrics]");
    metrics.replaceChildren();
    if(dashboard) {
      const today = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
      const reference = date.value || today;
      const monday = new Date(reference + "T12:00:00Z");
      monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
      const periods = [
        ["Semana",monday.toISOString().slice(0,10)],
        ["Mês",reference.slice(0,7) + "-01"],
        ["Ano",reference.slice(0,4) + "-01-01"]
      ];
      for (const [label,start] of periods) {
        const inPeriod = matching.filter(row => {
          const day = local(row.event_at).slice(0,10);
          return day >= start && day <= reference;
        });
        const total = inPeriod.reduce((count,row)=>count+row.quantity,0);
        const card = make("button","");
        card.type = "button";
        card.className = "ops-card";
        card.setAttribute("aria-pressed",String(selectedPeriod === label));
        card.onclick = () => {
          selectedPeriod = selectedPeriod === label ? "" : label;
          render();
          [...metrics.children].find(button=>button.firstChild.textContent===label)?.focus();
        };
        if (selectedPeriod === label) filtered = inPeriod;
        card.append(make("strong",label),make("span",String(total)));
        metrics.append(card);
      }
    }
    if (dashboard) renderCharts(filtered);
    if (!dashboard) {
      const labels = {faltas:"Faltas",extras:"Extras de plantão",trocas:"Trocas de plantão"};
      const headers = ["Operador","Plantão","Data e hora"];
      if (kind==="faltas") headers.push("Quantidade","Comunicada","Motivo");
      if (kind==="trocas") headers.push("Operador da troca","Plantão da troca","Data e hora da troca");
      window.SmartExport?.mount(q("[data-export]"),labels[kind],()=>[headers,...filtered.map(row=>{
        const fields=[row.operator_name,shiftName(row.shift_id),format(row.event_at)];
        if (kind==="faltas") fields.push(row.quantity,row.communicated?"Sim":"Não",row.reason);
        if (kind==="trocas") fields.push(row.partner_name,shiftName(row.partner_shift_id),format(row.partner_at));
        return fields;
      })]);
    }
    status.textContent=filtered.length + (filtered.length===1?" registro":" registros");
    const list=q("[data-records]");list.replaceChildren();
    for(const row of filtered) {
      const card=make("article","");const button=make("button","Ver detalhes");button.type="button";button.className="ops-secondary";button.onclick=()=>open(row);
      card.append(make("strong",row.operator_name),make("small",shiftName(row.shift_id)+" · "+format(row.event_at)),button);list.append(card);
    }
    if(!filtered.length) list.append(make("p","Nenhum registro encontrado."));
  }
  function renderCharts(rows) {
    const year = date.value.slice(0,4) || new Intl.DateTimeFormat("pt-BR",{year:"numeric",timeZone:"America/Sao_Paulo"}).format(new Date());
    const months = Array(12).fill(0);
    const groups = new Map();
    for (const row of rows) {
      const day = local(row.event_at);
      if (day.startsWith(year + "-")) months[Number(day.slice(5,7)) - 1] += row.quantity;
      groups.set(row.shift_id,(groups.get(row.shift_id) || 0) + row.quantity);
    }
    function chart(title, data, layout) {
      const panel = make("section","");
      panel.className = "management-chart";
      panel.append(make("h2",title));
      if (!data.some(([,value]) => value > 0)) {
        panel.append(make("p","Sem registros para os filtros escolhidos."));
        if (layout !== "chart-months") return panel;
      }
      const list = make("ul","");
      list.className = layout;
      const max = Math.max(1,...data.map(([,value]) => value));
      for (const [label,value] of data) {
        const item = make("li","");
        item.style.setProperty("--amount", (value / max) * 100 + "%");
        const bar = make("span","");
        bar.className = "chart-bar";
        bar.setAttribute("aria-hidden","true");
        const track = make("div","");
        track.className = "chart-track";
        track.append(bar);
        item.append(make("span",label),track,make("strong",String(value)));
        list.append(item);
      }
      panel.append(list);
      return panel;
    }
    const labels = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
    const shiftsByTotal = [...groups].sort((a,b) => b[1]-a[1]).map(([id,value]) => [shiftName(id),value]);
    q("[data-charts]").replaceChildren(
      chart("Evolução mensal · " + year,months.map((value,index) => [labels[index],value]),"chart-months"),
      chart(kind === "faltas" ? "Faltas por plantão" : "Extras por plantão",shiftsByTotal,"chart-shifts")
    );
  }
  async function load() {
    const current=++sequence;
    status.textContent="Carregando dados…";
    const all=[];
    for(let offset=0;;offset+=500) {
      let query=db.from("staff_events").select("*").eq("kind",kind).order("event_at",{ascending:false}).order("id").range(offset,offset+499);
      if(fixedShift && profile.shift_id) query=query.eq("shift_id",profile.shift_id);
      const page=unwrap(await query);
      if (current !== sequence || !dialog.isConnected) return;
      all.push(...page);
      if(page.length<500) break;
    }
    records=all;
    render();
  }
  const report=error=> {status.textContent=error.message || "Não foi possível carregar a gestão.";};
  form.onsubmit=async event => {
    event.preventDefault();
    const button=form.querySelector("button");button.disabled=true;
    const d=new FormData(form), k=editing?.kind || kind;
    const values={
      operator_name:d.get("operator_name").trim(),shift_id:fixedShift?profile.shift_id:d.get("shift_id"),
      event_at:d.get("event_at")+"-03:00",quantity:k==="faltas"?Number(d.get("quantity")):1,
      reason:k==="faltas"?d.get("reason").trim():"",
      communicated:k==="faltas"?d.get("communicated")==="true":null,
      partner_name:k==="trocas"?d.get("partner_name").trim():null,
      partner_shift_id:k==="trocas"?d.get("partner_shift_id"):null,partner_at:k==="trocas"?d.get("partner_at")+"-03:00":null,
    };
    try {
      unwrap(await (editing?db.from("staff_events").update(values).eq("id",editing.id):db.from("staff_events").insert({...values,kind:k})).select("id").single());
      dialog.close();await load();
    } catch(error) {q("[data-error]").textContent=error.message || "Não foi possível salvar.";}
    finally {button.disabled=false;}
  };
  q("[data-mode=new]").onclick=()=>{if(fixedShift && !profile.shift_id){status.textContent="Peça à coordenação para vincular um plantão à sua conta.";return;}open(null,true);};
  const toggles = [...target.querySelectorAll("[data-kind-value]")];
  for (const toggle of toggles) {
    toggle.onclick = () => {
      if (kind === toggle.dataset.kindValue) return;
      kind = toggle.dataset.kindValue;
      for (const button of toggles) button.setAttribute("aria-pressed",String(button === toggle));
      records = [];
      render();
      load().catch(report);
    };
  }
  for(const input of [search,date,filter]) input.oninput=render;
  await load().catch(report);
};
