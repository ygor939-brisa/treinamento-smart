(() => {
  const backend = window.SmartBackend;
  const roleLabels = { admin:"Administrador", coordinator:"Coordenador", operator:"Operador", supervisor:"Supervisor" };
  const home = { id:"inicio", label:"Início", icon:"home", href:"operacoes.html#inicio" };
  const settings = { id:"settings", label:"Configurações de abas", icon:"settings", href:"operacoes.html#settings" };
  const page = (id,label,icon,description) => ({ id,label,icon,description,href:"index.html#" + id });
  const ops = (id,label,icon,description) => ({ id,label,icon,description,href:"operacoes.html#" + id });
  const groups = [
    { label:"Operação", icon:"manual-operational", items:[
      page("manuais","Manuais de teclado","keyboard","Consulte instruções por modelo."),
      page("manuais-tecnologia","Manuais de tecnologia","technology","Consulte os materiais das plataformas."),
      page("desbloqueio","Desbloqueio sem sinal","unlock","Abra os roteiros da operação."),
      ops("espelhamento","Manuais espelhamento","technology","Consulte os guias por tecnologia."),
    ] },
    { label:"Passagem de plantão", icon:"handover", items:[
      ops("register","Realizar passagem","suggestion","Registre o turno e suas pendências."),
      ops("received","Recebidas","news","Consulte as passagens de outros operadores."),
      ops("history","Histórico","history","Acompanhe os registros de cada base."),
    ] },
    { label:"Ferramentas", icon:"tools", items:[
      page("ferramenta-vgeo","VGeo · DNIT","vgeo-map","Consulte mapas e rodovias."),
      page("ferramenta-nc-maker","NC Maker","nc-communication","Prepare comunicações."),
      page("ferramenta-sinal","SINAL · PRF","vehicle-alert","Consulte o material da PRF."),
      page("mapa-risco","Mapa de risco","map-risk","Consulte os mapas cadastrados."),
      page("novidades","Novidades","news","Acompanhe os avisos do portal."),
      page("codigo-fonetico","Código fonético","phonetic-code","Consulte os códigos de comunicação."),
      page("sugestoes","Sugestões","suggestion","Envie sugestões à equipe."),
      ops("anotacoes","Anotações","news","Escreva e organize suas notas."),
      ops("sugestoes-recebidas","Sugestões recebidas","news","Consulte quem enviou cada sugestão."),
    ] },
    { label:"Gestão", icon:"users-manage", items:[
      ops("faltas","Faltas","news","Faltas do seu plantão."),
      ops("faltas-geral","Faltas","history","Consulte as faltas de todos os plantões."),
      ops("extras","Extras de plantão","suggestion","Registro e histórico de extras."),
      ops("trocas","Trocas de plantão","handover","Registro e histórico de trocas."),
      ops("gestao-dashboard","Dashboard","technology","Totais de faltas e extras."),
    ] },
    { label:"Configurações", icon:"settings", items:[
      ops("bases","Bases e operações","map-risk","Cadastre e consulte bases."),
      ops("users","Configurações de usuários","users-manage","Crie acessos e gerencie permissões."),

    ] },
  ];
  const cosmo = page("analista","Cosmo","cosmo","Converse com o assistente do portal.");
  const catalog = [...groups.flatMap(group => group.items), cosmo];
  const actions = { keyboard:"manuais",technology:"manuais-tecnologia","risk-map":"mapa-risco",news:"novidades",cosmo:"analista",shifts:"bases",unlock:"desbloqueio" };
  const manager = (role) => ["admin","coordinator"].includes(role);
  const available = (id, role) => {
    if (id === "faltas") return role === "supervisor";
    if (["faltas-geral","extras","trocas"].includes(id)) return role !== "operator";
    if (id === "gestao-dashboard") return manager(role);
    if (id === "register") return role !== "supervisor";
    if (["content","sugestoes-recebidas"].includes(id)) return role === "admin";
    if (["users","bases"].includes(id)) return manager(role);
    return true;
  };
  const permitted = (id, profile) => {
    if (!available(id,profile.role)) return false;
    if (profile.tabs_configured) return profile.portal_tabs.includes(id);
    if (id === "faltas-geral" && profile.role === "supervisor") return false;
    if (manager(profile.role)) return true;
    if (id === "received") return profile.portal_tabs.includes("history");
    if (["register","history"].includes(id)) return profile.portal_tabs.includes(id);
    return true;
  };
  function canPublish(area,profile) {
    const tab = actions[area];
    if (!profile || !tab || !permitted(tab,profile) || (area === "shifts" && !manager(profile.role))) return false;
    return profile.portal_actions == null ? manager(profile.role) : profile.portal_actions.includes(area);
  }
  const lineIcons = {
    handover: '<path d="M3 8h15m-4-4 4 4-4 4M21 16H6m4-4-4 4 4 4"/>',
    history: '<path d="M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7m2-5v5l3 2"/>',
    logout: '<path d="M10 4H4v16h6m3-4 4-4-4-4m-5 4h12"/>',
  };
  const icon = (name) => lineIcons[name]
    ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + lineIcons[name] + '</svg>'
    : '<img src="assets/icons/svg/' + name + '.svg" alt="" />';
  const route = () => location.hash.slice(1) || "inicio";
  function mount(profile) {
    const header = document.createElement("header");
    header.className = "workspace-header";
    header.innerHTML = '<div class="workspace-bar"><a class="workspace-brand" href="operacoes.html#inicio"><img src="assets/smart-risk-logo.png" alt="" /><strong>Portal SmartTech</strong></a><span class="workspace-profile"></span><button class="workspace-toggle" type="button" aria-expanded="false" aria-controls="workspaceMenu">Menu</button><button class="workspace-logout" type="button">' + icon("logout") + ' Sair</button></div><nav class="workspace-nav" id="workspaceMenu" aria-label="Navegação do portal"></nav>';
    header.querySelector(".workspace-profile").textContent = profile.name + " · " + roleLabels[profile.role];
    const menu = header.querySelector("nav");
    const toggle = header.querySelector(".workspace-toggle");
    const link = (item) => {
      const a = document.createElement("a");
      a.href = item.href;
      a.dataset.portalRoute = item.id;
      a.innerHTML = icon(item.icon) + '<span>' + item.label + '</span>';
      return a;
    };
    menu.append(link(home));
    const closeGroups = () => {
      menu.querySelectorAll("[aria-expanded]").forEach(button => button.setAttribute("aria-expanded","false"));
    };
    function closeMenu() {
      menu.classList.remove("open");
      toggle.setAttribute("aria-expanded","false");
      closeGroups();
    }
    toggle.onclick = () => {
      const open = menu.classList.toggle("open");
      toggle.setAttribute("aria-expanded",String(open));
      if (!open) closeGroups();
    };
    for (const group of groups) {
      const destinations = group.items.filter(item => permitted(item.id,profile));
      if (!destinations.length) continue;
      const items = group.label === "Configurações" && destinations.length > 1 ? [settings,...destinations] : destinations;
      if (items.length === 1) { menu.append(link(items[0])); continue; }
      const container = document.createElement("div");
      container.className = "workspace-group";
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-expanded","false");
      button.setAttribute("aria-controls","workspace-group-" + items[0].id);
      button.innerHTML = icon(group.icon) + '<span>' + group.label + '</span><span aria-hidden="true">⌄</span>';
      const dropdown = document.createElement("div");
      dropdown.className = "workspace-dropdown";
      dropdown.id = "workspace-group-" + items[0].id;
      for (const item of items) dropdown.append(link(item));
      const open = () => { closeGroups(); button.setAttribute("aria-expanded","true"); };
      const close = () => button.setAttribute("aria-expanded","false");
      button.onclick = event => {
        if (event.detail && matchMedia("(hover: hover) and (min-width: 901px)").matches) { open(); return; }
        if (button.getAttribute("aria-expanded") === "true") close(); else open();
      };
      container.addEventListener("pointerenter", event => { if (event.pointerType === "mouse" && matchMedia("(min-width: 901px)").matches) open(); });
      container.addEventListener("pointerleave", event => { if (event.pointerType === "mouse" && matchMedia("(min-width: 901px)").matches) close(); });
      container.addEventListener("focusout", event => { if (!container.contains(event.relatedTarget)) close(); });
      container.addEventListener("keydown", event => {
        if (event.key === "Escape") { event.stopPropagation(); close(); button.focus(); }
        if (event.key === "ArrowDown" && event.target === button) { event.preventDefault(); open(); dropdown.querySelector("a").focus(); }
      });
      container.append(button,dropdown);
      menu.append(container);
    }
    if (permitted(cosmo.id,profile)) menu.append(link(cosmo));
    menu.addEventListener("click", event => { if (event.target.closest("a")) closeMenu(); });
    document.addEventListener("pointerdown", event => { if (!header.contains(event.target)) closeMenu(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape") closeMenu(); });
    const mark = () => {
      const id = document.body.matches("[data-admin-page]") ? "content" : route();
      menu.querySelectorAll("[data-portal-route]").forEach(a => {
        if (a.dataset.portalRoute === id) a.setAttribute("aria-current","page"); else a.removeAttribute("aria-current");
      });
      menu.querySelectorAll(".workspace-group").forEach(group => {
        group.toggleAttribute("data-current",Boolean(group.querySelector('[aria-current="page"]')));
      });
    };
    addEventListener("hashchange",mark);
    addEventListener("portal-route",mark);
    mark();
    header.querySelector(".workspace-logout").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await backend.signOut();
        for (const key of ["smartCurrentUserV1","smartAdminAuthenticatedV4","smartCoordinatorAuthenticatedV1"]) localStorage.removeItem(key);
        location.assign("index.html#inicio");
      } catch {
        button.disabled = false;
        button.textContent = "Tentar sair novamente";
      }
    };
    document.body.prepend(header);
    document.body.classList.add("workspace-authenticated");
  }
  const current = backend?.configured ? backend.currentUser() : Promise.resolve(null);
  window.SmartPortal = { current, groups, catalog, permitted, available, canPublish, actions, icon, roleLabels, profile:null };
  window.SmartPortal.ready = current.then(session => {
    if (!session) {
      const handover = document.querySelector(".guest-handover");
      handover?.addEventListener("pointerleave", event => {
        if (event.pointerType === "mouse") handover.open = false;
      });
      return null;
    }
    const { profile } = session;
    if (profile.must_change_password) { location.replace("admin-login.html#nova-senha"); return null; }
    profile.portal_tabs ||= [];
    window.SmartPortal.profile = profile;
    if (document.body.matches("[data-public-portal]") && ["inicio","painel"].includes(route())) {
      location.replace(home.href);
      return session;
    }
    if (document.body.matches("[data-admin-page]")) {
      location.replace(permitted("bases",profile) || permitted("users",profile) ? "operacoes.html#settings" : home.href);
      return session;
    }
    if (document.body.matches("[data-public-portal]") && ((route()==="cosmo-config" && !canPublish("cosmo",profile)) || (catalog.some(item => item.id === route()) && !permitted(route(),profile)))) {
      location.replace(home.href);
      return session;
    }
    mount(profile);
    return session;
  });
  window.SmartPortal.ready.catch(console.error);
})();
