(async function () {
  const get = (id) => document.getElementById(id);
  const status = get("status");
  const backend = window.SmartBackend;
  const db = backend?.client;
  const navigation = [...document.querySelectorAll("[data-panel]")];

  function requireData(result) {
    if (result.error) throw result.error;
    return result.data;
  }

  function openTab(id) {
    for (const button of navigation) {
      const selected = button.dataset.panel === id && !button.hidden;
      button.setAttribute("aria-current", String(selected));
      get(button.dataset.panel).hidden = !selected;
    }
    if (id === "history") loadHistory().catch(reportError);
  }

  function reportError(error) {
    status.textContent = error?.message || "Não foi possível concluir a operação.";
  }

  function bindForm(id, action) {
    get(id).addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = event.submitter;
      button.disabled = true;
      status.textContent = "";
      try {
        await action(new FormData(event.currentTarget), event.currentTarget);
      } catch (error) {
        reportError(error);
      } finally {
        button.disabled = false;
      }
    });
  }

  async function loadBases() {
    const bases = requireData(await db.from("operation_bases").select("id,name").order("name"));
    const selects = [get("historyBase"), get("handoverForm").elements.base, get("accessForm").elements.base];
    for (const select of selects) {
      const previous = select.value;
      select.replaceChildren(...bases.map(({ id, name }) => new Option(name, id)));
      if (bases.some(({ id }) => id === previous)) select.value = previous;
    }
  }

  async function loadHistory() {
    const base = get("historyBase").value;
    const entries = get("entries");
    entries.textContent = base ? "Carregando…" : "Nenhuma base disponível.";
    if (!base) return;
    const records = requireData(await db.from("shift_handovers").select("shift,summary,pending,author_name,created_at")
      .eq("base_id", base).order("created_at", { ascending: false }).limit(100));
    if (get("historyBase").value !== base) return;
    entries.textContent = records.length ? "" : "Nenhuma passagem registrada nesta base.";
    for (const entry of records) {
      const article = document.createElement("article");
      const title = document.createElement("strong");
      title.textContent = [entry.shift, entry.author_name, new Date(entry.created_at).toLocaleString("pt-BR")].join(" · ");
      const summary = document.createElement("p");
      summary.textContent = entry.summary;
      article.append(title, summary);
      if (entry.pending) {
        const pending = document.createElement("p");
        pending.textContent = "Pendências: " + entry.pending;
        article.append(pending);
      }
      entries.append(article);
    }
  }

  try {
    const current = await backend?.currentUser();
    if (!current) {
      get("login").hidden = false;
      status.textContent = "Entre com seu acesso para consultar as operações.";
      return;
    }
    const profile = requireData(await db.from("profiles").select("name,role,portal_tabs")
      .eq("id", current.user.id).single());
    const manager = ["admin", "coordinator"].includes(profile.role);
    const labels = { admin: "Administração", coordinator: "Coordenação", supervisor: "Supervisão", operator: "Operação" };
    get("identity").textContent = profile.name + " · " + labels[profile.role];
    get("logout").hidden = false;
    get("logout").onclick = async () => {
      try {
        await backend.signOut();
        localStorage.removeItem("smartCurrentUserV1");
        localStorage.removeItem("smartAdminAuthenticatedV4");
        localStorage.removeItem("smartCoordinatorAuthenticatedV1");
        location.href = "index.html";
      } catch (error) { reportError(error); }
    };
    const allowed = manager ? ["history", "register", "settings"] : profile.portal_tabs;
    for (const button of navigation) {
      button.hidden = !allowed.includes(button.dataset.panel);
      button.onclick = () => openTab(button.dataset.panel);
    }
    get("historyBase").onchange = () => loadHistory().catch(reportError);
    await loadBases();
    const requested = location.hash.slice(1);
    openTab(allowed.includes(requested) ? requested : allowed[0]);
    if (!allowed.length) status.textContent = "Seu acesso ainda não tem abas de operação atribuídas.";

    bindForm("handoverForm", async (data, form) => {
      requireData(await db.from("shift_handovers").insert({
        base_id: data.get("base"), shift: data.get("shift"), summary: data.get("summary").trim(), pending: data.get("pending").trim(),
      }));
      form.elements.summary.value = "";
      form.elements.pending.value = "";
      status.textContent = "Passagem de plantão registrada.";
    });

    if (!manager) return;
    bindForm("baseForm", async (data, form) => {
      requireData(await db.from("operation_bases").insert({ name: data.get("name").trim() }));
      form.reset();
      await loadBases();
      status.textContent = "Base cadastrada.";
    });
    const access = get("accessForm");
    const syncRole = () => {
      const option = get("registerOption");
      option.hidden = access.elements.role.value !== "operator";
      option.querySelector("input").disabled = option.hidden;
    };
    access.elements.role.onchange = syncRole;
    bindForm("accessForm", async (data, form) => {
      const tabs = data.getAll("tabs");
      if (!tabs.length) throw new Error("Selecione ao menos uma aba.");
      await backend.createUser({
        name: data.get("name").trim(), email: data.get("email").trim().toLowerCase(), password: data.get("password"),
        role: data.get("role"), baseId: data.get("base"), tabs,
      });
      form.reset();
      syncRole();
      status.textContent = "Usuário criado e vinculado à base.";
    });
  } catch (error) {
    reportError(error);
    get("login").hidden = false;
  }
})();
