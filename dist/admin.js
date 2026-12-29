const ADMIN_LOGIN = "admin@smartrisk.com.br";
const ADMIN_PASSWORD = "SmartRisk@2026";
const ADMIN_SESSION_KEY = "smartAdminAuthenticatedV4";
const USERS_KEY = "smartUsersV1";
const CURRENT_USER_KEY = "smartCurrentUserV1";
const SUGGESTIONS_KEY = "smartSuggestionsV1";
const escapeAdminHtml = (value = "") => String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[character]));
const DEFAULT_COSMO_KNOWLEDGE = [
  { keywords: ["caminhão", "caminhao", "truck", "tipos de caminhão", "tipos de caminhao"], answer: "Caminhão é um veículo rodoviário projetado para transportar cargas. Entre as configurações mais comuns estão VUC/3⁄4, toco, truck ou trucado e cavalo mecânico com semirreboque. A carroceria pode ser baú, sider, graneleira, tanque, frigorífica, cegonha, prancha ou outro modelo adequado à carga." },
  { keywords: ["logística", "logistica"], answer: "Logística é o planejamento e o controle do fluxo de mercadorias, informações e recursos desde a origem até o destino. Ela envolve coleta, armazenagem, transporte, rastreamento e entrega." },
  { keywords: ["carreta", "semirreboque", "semi reboque"], answer: "Carreta é o conjunto usado no transporte de cargas formado, em geral, por um cavalo mecânico e um semirreboque. O semirreboque não possui tração própria e depende do cavalo mecânico." },
  { keywords: ["cavalo mecânico", "cavalo mecanico"], answer: "Cavalo mecânico é a parte motorizada do conjunto rodoviário. Ele possui cabine e motor e é responsável por tracionar a carreta ou o semirreboque." },
  { keywords: ["rota", "itinerário", "itinerario"], answer: "Rota é o caminho planejado entre a origem e o destino. Na operação logística, ela considera pontos de parada, restrições, horários, riscos e o tempo estimado de chegada." },
  { keywords: ["carga", "embarque", "coleta", "entrega"], answer: "Carga é o conjunto de mercadorias transportadas. O fluxo normalmente passa por coleta, conferência, embarque, transporte, monitoramento, descarga e confirmação da entrega." },
  { keywords: ["rastreamento", "monitoramento"], answer: "Rastreamento acompanha a posição e os eventos do veículo por tecnologias embarcadas. O monitoramento usa essas informações para apoiar a operação, identificar desvios e tratar ocorrências conforme o procedimento autorizado." },
  { keywords: ["motorista", "condutor"], answer: "O motorista ou condutor é o profissional responsável pela condução segura do veículo, pela conferência operacional e pela comunicação de ocorrências durante a viagem." },
  { keywords: ["transportadora", "embarcador", "destinatário", "destinatario"], answer: "O embarcador é quem contrata ou origina o transporte da carga; a transportadora executa o deslocamento; e o destinatário recebe a mercadoria no destino." },
  { keywords: ["janela", "lead time", "prazo"], answer: "Janela é o período permitido para coleta ou entrega. Lead time é o tempo total entre o início e a conclusão de um processo logístico, incluindo espera, transporte e conferências." },
  { keywords: ["lacre", "lacres"], answer: "O lacre ajuda a preservar e comprovar a integridade do compartimento de carga. Seu número e condição devem ser conferidos e registrados conforme o procedimento da operação." },
];
const normalizeCosmoText = (value = "") => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

const loginForm = document.getElementById("adminAccessForm");
function showTemporaryPassword() {
  if (!loginForm || document.getElementById("temporaryPasswordForm")) return;
  loginForm.hidden = true;
  const form = document.createElement("form");
  form.id = "temporaryPasswordForm";
  form.innerHTML = '<h2>Crie sua nova senha</h2><label>Nova senha<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><label>Confirme a senha<input name="confirmation" type="password" minlength="8" required autocomplete="new-password"></label><p role="status"></p><button type="submit">Salvar nova senha</button>';
  loginForm.after(form);
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    const notice = form.querySelector("[role=status]");
    const {password,confirmation} = form.elements;
    if (password.value !== confirmation.value) { notice.textContent = "As senhas precisam ser iguais."; return; }
    button.disabled = true;
    try {
      const {error} = await window.SmartBackend.client.auth.updateUser({password:password.value});
      if (error) throw error;
      const session = await window.SmartBackend.currentUser();
      if (!session || session.profile.must_change_password) throw new Error("A senha precisa ser diferente da temporária.");
      location.replace("operacoes.html#inicio");
    } catch (error) { notice.textContent = error.message; button.disabled = false; }
  };
}
if (loginForm && location.hash === "#nova-senha") {
  window.SmartBackend?.currentUser().then(session => {
    if (session?.profile.must_change_password) showTemporaryPassword();
  }).catch(console.error);
}
if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = document.getElementById("adminAccessEmail").value.trim().toLowerCase();
    const password = document.getElementById("adminAccessPassword").value;
    if (window.SmartBackend?.configured) {
      try {
        const { profile } = await window.SmartBackend.signIn(email, password);
        const currentUser = { name: profile.name, email: profile.email, role: profile.role };
        localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(currentUser));
        document.getElementById("loginError").hidden = true;
        if (profile.must_change_password) { showTemporaryPassword(); return; }
        if (profile.role === "admin") localStorage.setItem(ADMIN_SESSION_KEY, "true");
        else localStorage.removeItem(ADMIN_SESSION_KEY);
        localStorage.removeItem("smartCoordinatorAuthenticatedV1");
        window.location.href = "operacoes.html#inicio";
      } catch (error) {
        console.error(error);
        const loginError = document.getElementById("loginError");
        const message = String(error?.message || "").toLocaleLowerCase("pt-BR");
        if (message.includes("invalid login credentials")) loginError.textContent = "E-mail ou senha inválidos no Supabase.";
        else if (message.includes("email not confirmed")) loginError.textContent = "O e-mail ainda não foi confirmado no Supabase.";
        else if (message.includes("profiles") || message.includes("multiple") || message.includes("row")) loginError.textContent = "O login funcionou, mas o perfil do usuário não foi encontrado. Verifique a tabela profiles.";
        else loginError.textContent = `Falha no Supabase: ${error?.message || "erro desconhecido"}`;
        loginError.hidden = false;
      }
      return;
    }
    const passwordHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password)).then((buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join(""));
    const storedUser = JSON.parse(localStorage.getItem(USERS_KEY) || "[]").find((user) => user.email === email && user.passwordHash === passwordHash);
    const builtInAdmin = email === ADMIN_LOGIN && password === ADMIN_PASSWORD;
    const valid = builtInAdmin || Boolean(storedUser);
    document.getElementById("loginError").hidden = valid;
    if (!valid) return;
    const currentUser = builtInAdmin ? { name: "Administrador Smart Risk", email, role: "admin" } : { name: storedUser.name, email: storedUser.email, role: storedUser.role };
    localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(currentUser));
    if (currentUser.role === "admin") {
      localStorage.setItem(ADMIN_SESSION_KEY, "true");
      window.location.href = "admin.html#settings";
    } else {
      localStorage.removeItem(ADMIN_SESSION_KEY);
      localStorage.setItem("smartCoordinatorAuthenticatedV1", "true");
      window.location.href = "index.html#painel";
    }
  });
}

if (document.body.hasAttribute("data-admin-page")) {
  if (localStorage.getItem(ADMIN_SESSION_KEY) !== "true") window.location.replace("admin-login.html");

  const adminCosmoStatus = document.querySelector(".cosmo-workspace > header small");
  if (adminCosmoStatus) adminCosmoStatus.textContent = "Ambiente administrativo";
  const cosmoSettingsButton = document.getElementById("openCosmoSettings");
  cosmoSettingsButton.setAttribute("aria-label", "Configurar o Cosmo e o conteúdo");
  cosmoSettingsButton.title = "Configurações";
  document.getElementById("adminChatInput").placeholder = "Pergunte ao Cosmo... Enter para enviar";

  let toastTimer;
  const showAdminToast = (message) => {
    const toast = document.getElementById("adminToast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
  };

  document.getElementById("adminPageLogout").addEventListener("click", async () => {
    if (window.SmartBackend?.configured) await window.SmartBackend.signOut().catch(console.error);
    localStorage.removeItem(ADMIN_SESSION_KEY);
    localStorage.removeItem(CURRENT_USER_KEY);
    window.location.href = "admin-login.html";
  });
  document.getElementById("adminBackButton")?.addEventListener("click", () => {
    if (history.length > 1) history.back();
    else window.location.href = "index.html#inicio";
  });

  const activateAdminPage = (name) => {
    const activeButton = document.querySelector(`[data-admin-page-tab="${name}"]`);
    if (!activeButton) return;
    document.querySelectorAll("[data-admin-page-tab]").forEach((item) => item.classList.toggle("active", item === activeButton));
    document.querySelectorAll("[data-admin-page-panel]").forEach((panel) => panel.classList.toggle("active", panel.dataset.adminPagePanel === name));
    if (location.hash !== `#${name}`) history.replaceState(null, "", `#${name}`);
  };
  document.querySelectorAll("[data-admin-page-tab]").forEach((button) => button.addEventListener("click", () => activateAdminPage(button.dataset.adminPageTab)));
  const initialAdminPage = location.hash.slice(1);
  if (["cosmo", "settings"].includes(initialAdminPage)) activateAdminPage(initialAdminPage);
  else activateAdminPage("settings");

  document.getElementById("openCosmoSettings").addEventListener("click", () => activateAdminPage("settings"));
  document.querySelectorAll("[data-settings-tab]").forEach((button) => button.addEventListener("click", () => {
    document.querySelectorAll("[data-settings-tab]").forEach((item) => item.classList.toggle("active", item === button));
    document.querySelectorAll("[data-settings-panel]").forEach((panel) => panel.classList.toggle("active", panel.dataset.settingsPanel === button.dataset.settingsTab));
  }));

  const requestedSection = new URLSearchParams(location.search).get("section");
  if (requestedSection) [...document.querySelectorAll("[data-settings-tab]")].find(button => button.dataset.settingsTab === requestedSection)?.click();

  const renderCosmoContexts = () => {
    const items = JSON.parse(localStorage.getItem("smartKnowledge") || "[]");
    const target = document.getElementById("cosmoContextList");
    target.innerHTML = items.length ? items.map((item) => `<article><span><b>${escapeAdminHtml(item.title || "Contexto do Cosmo")}</b><small>${escapeAdminHtml(item.category || "Orientação")} · ${(item.keywords || []).map(escapeAdminHtml).join(", ") || "sem palavras-chave"}</small></span><button type="button" data-delete-context="${item.id}" aria-label="Excluir ${escapeAdminHtml(item.title || "contexto")}">Excluir</button></article>`).join("") : `<article><span><b>Nenhum contexto adicional</b><small>Orientações e conversas salvas aparecerão aqui.</small></span></article>`;
    target.querySelectorAll("[data-delete-context]").forEach((button) => button.addEventListener("click", () => {
      const next = items.filter((item) => item.id !== button.dataset.deleteContext);
      localStorage.setItem("smartKnowledge", JSON.stringify(next));
      const conversations = JSON.parse(localStorage.getItem("smartSavedCosmoConversations") || "[]").filter((item) => item.id !== button.dataset.deleteContext);
      localStorage.setItem("smartSavedCosmoConversations", JSON.stringify(conversations));
      renderCosmoContexts();
      showAdminToast("Contexto removido do Cosmo.");
    }));
  };

  const renderAdminFiles = () => {
    const items = JSON.parse(localStorage.getItem("smartPendingFiles") || "[]");
    const target = document.getElementById("adminFilesList");
    target.innerHTML = items.length ? items.map((item) => `<article><span><b>${escapeAdminHtml(item.name)}</b><small>${escapeAdminHtml(item.status || item.type)}</small></span><button type="button" data-delete-file="${item.id}" aria-label="Excluir ${escapeAdminHtml(item.name)}">Excluir</button></article>`).join("") : `<article><span><b>Nenhum arquivo do Cosmo</b><small>Os arquivos registrados aparecerão aqui.</small></span></article>`;
    target.querySelectorAll("[data-delete-file]").forEach((button) => button.addEventListener("click", () => {
      localStorage.setItem("smartPendingFiles", JSON.stringify(items.filter((item) => item.id !== button.dataset.deleteFile)));
      renderAdminFiles();
      showAdminToast("Arquivo removido do Cosmo.");
    }));
  };
  document.getElementById("registerAdminFiles").addEventListener("click", () => {
    const files = [...document.getElementById("adminKnowledgeFiles").files];
    if (!files.length) { showAdminToast("Selecione ao menos um arquivo."); return; }
    const items = JSON.parse(localStorage.getItem("smartPendingFiles") || "[]");
    files.forEach((file) => items.unshift({ id: crypto.randomUUID(), name: file.name, type: file.type || "Arquivo", size: file.size, status: "Registrado para processamento" }));
    localStorage.setItem("smartPendingFiles", JSON.stringify(items));
    document.getElementById("adminKnowledgeFiles").value = "";
    renderAdminFiles();
    showAdminToast(`${files.length} arquivo(s) registrado(s).`);
  });

  const renderAdminManuals = async () => {
    const items = (await window.ManualStore.list()).filter((item) => ["keyboard", "technology"].includes(item.category));
    const target = document.getElementById("adminManualUploadsList");
    const categoryLabels = { keyboard: "Manual do teclado", technology: "Tecnologia/software" };
    target.innerHTML = items.length ? items.sort((a, b) => b.createdAt - a.createdAt).map((item) => `<article><span><b>${escapeAdminHtml(item.title)}</b><small>${escapeAdminHtml(item.technologyName)} · ${categoryLabels[item.category] || "Documento"}</small></span><button type="button" data-delete-manual="${item.id}" aria-label="Excluir ${escapeAdminHtml(item.title)}">Excluir</button></article>`).join("") : `<article><span><b>Nenhum manual adicionado</b><small>Os documentos enviados aparecerão aqui e na biblioteca pública.</small></span></article>`;
    target.querySelectorAll("[data-delete-manual]").forEach((button) => button.addEventListener("click", async () => {
      await window.ManualStore.remove(button.dataset.deleteManual);
      await renderAdminManuals();
      showAdminToast("Manual removido.");
    }));
  };
  document.getElementById("adminManualUploadForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const file = document.getElementById("adminManualFile").files[0];
    const technologySelect = document.getElementById("adminManualTechnology");
    const category = document.getElementById("adminManualType").value;
    await window.ManualStore.add({ id: crypto.randomUUID(), technology: technologySelect.value, technologyName: technologySelect.options[technologySelect.selectedIndex].text, category, title: document.getElementById("adminManualName").value.trim(), fileName: file.name, mime: file.type, size: file.size, createdAt: Date.now(), file });
    event.target.reset();
    await renderAdminManuals();
    showAdminToast("Manual adicionado e publicado na biblioteca local.");
  });

  const mediaObjectUrls = { "risk-map": [], news: [] };
  const mediaLabels = { "risk-map": "Mapa de risco", news: "Novidade" };
  const renderAdminMedia = async (category, targetId) => {
    mediaObjectUrls[category].forEach((url) => URL.revokeObjectURL(url));
    mediaObjectUrls[category] = [];
    const items = (await window.ManualStore.list()).filter((item) => item.category === category).sort((a, b) => b.createdAt - a.createdAt);
    const target = document.getElementById(targetId);
    target.innerHTML = items.length ? items.map((item) => {
      const url = URL.createObjectURL(item.file);
      mediaObjectUrls[category].push(url);
      return `<article class="media-admin-item"><img src="${url}" alt="" /><span><b>${escapeAdminHtml(item.title)}</b><small>${escapeAdminHtml(item.fileName)}${item.description ? ` · ${escapeAdminHtml(item.description)}` : ""}</small></span><button type="button" data-delete-media="${item.id}" aria-label="Excluir ${escapeAdminHtml(item.title)}">Excluir</button></article>`;
    }).join("") : `<article><span><b>Nenhum conteúdo publicado</b><small>As imagens adicionadas aparecerão aqui.</small></span></article>`;
    target.querySelectorAll("[data-delete-media]").forEach((button) => button.addEventListener("click", async () => {
      await window.ManualStore.remove(button.dataset.deleteMedia);
      await renderAdminMedia(category, targetId);
      showAdminToast(`${mediaLabels[category]} removido(a).`);
    }));
  };
  const registerMediaForm = (formId, category, titleId, descriptionId, filesId, targetId) => {
    document.getElementById(formId).addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = document.getElementById(titleId).value.trim();
      const description = document.getElementById(descriptionId).value.trim();
      const files = [...document.getElementById(filesId).files];
      if (!files.length) { showAdminToast("Selecione ao menos uma imagem."); return; }
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        await window.ManualStore.add({ id: crypto.randomUUID(), category, title: files.length > 1 ? `${title} · ${index + 1}` : title, description, fileName: file.name, mime: file.type, size: file.size, createdAt: Date.now() + index, file });
      }
      event.target.reset();
      await renderAdminMedia(category, targetId);
      showAdminToast(`${files.length} imagem(ns) publicada(s) em ${mediaLabels[category]}.`);
    });
  };
  registerMediaForm("riskMapUploadForm", "risk-map", "riskMapTitle", "riskMapDescription", "riskMapFiles", "riskMapAdminList");
  registerMediaForm("newsUploadForm", "news", "newsTitle", "newsDescription", "newsFiles", "newsAdminList");

  let adminConversation = [];
  const appendAdminChat = (text, role) => {
    const target = document.getElementById("adminChatMessages");
    target.insertAdjacentHTML("beforeend", `<div class="admin-chat-message ${role}">${role === "bot" ? '<img src="assets/analista-smart-robot.png" alt="" />' : ""}<p>${escapeAdminHtml(text).replace(/\n/g, "<br>")}</p></div>`);
    adminConversation.push({ role: role === "bot" ? "assistant" : "user", text: String(text) });
    target.scrollTop = target.scrollHeight;
  };
  document.getElementById("adminChatForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = document.getElementById("adminChatInput");
    const question = input.value.trim();
    if (!question) return;
    appendAdminChat(question, "user");
    input.value = "";
    const custom = JSON.parse(localStorage.getItem("smartKnowledge") || "[]");
    const choices = [...custom, ...DEFAULT_COSMO_KNOWLEDGE];
    const normalized = normalizeCosmoText(question);
    const ranked = choices.map((item) => ({ item, score: (item.keywords || []).reduce((total, key) => total + (normalized.includes(normalizeCosmoText(key)) ? 1 : 0), 0) })).sort((a, b) => b.score - a.score);
    const match = ranked[0]?.score ? ranked[0].item : null;
    if (match) {
      setTimeout(() => appendAdminChat(match.answer, "bot"), 250);
      return;
    }
    if (window.SmartBackend?.configured) {
      try {
        const answer = await window.SmartBackend.askCosmo(question, adminConversation.slice(-8));
        appendAdminChat(answer || "Não encontrei uma orientação segura para essa pergunta.", "bot");
      } catch (error) {
        console.error(error);
        appendAdminChat("No momento não consigo responder a pergunta. Tente novamente mais tarde.", "bot");
      }
      return;
    }
    setTimeout(() => appendAdminChat("Ainda não encontrei essa informação na base. Tente usar outras palavras ou salve uma conversa com a orientação correta.", "bot"), 250);
  });
  document.getElementById("adminChatInput").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      document.getElementById("adminChatForm").requestSubmit();
    }
  });
  document.getElementById("newAdminChat").addEventListener("click", () => {
    adminConversation = [];
    document.getElementById("adminChatMessages").innerHTML = '<div class="admin-chat-message bot"><img src="assets/analista-smart-robot.png" alt="" /><p>Nova conversa iniciada. Como posso ajudar?</p></div>';
  });
  document.getElementById("saveAdminChat").addEventListener("click", async () => {
    const question = [...adminConversation].reverse().find((message) => message.role === "user")?.text;
    const answer = [...adminConversation].reverse().find((message) => message.role === "assistant")?.text;
    if (!question || !answer) { showAdminToast("Converse com o Cosmo antes de salvar."); return; }
    const id = crypto.randomUUID();
    const saved = JSON.parse(localStorage.getItem("smartSavedCosmoConversations") || "[]");
    saved.unshift({ id, title: question.slice(0, 70), createdAt: Date.now(), messages: adminConversation.slice() });
    localStorage.setItem("smartSavedCosmoConversations", JSON.stringify(saved));
    const knowledge = JSON.parse(localStorage.getItem("smartKnowledge") || "[]");
    const keywords = question.toLocaleLowerCase("pt-BR").split(/[^a-záàâãéêíóôõúç0-9]+/i).filter((word) => word.length > 3).slice(0, 14);
    knowledge.unshift({ id, title: `Conversa salva: ${question.slice(0, 55)}`, category: "Conversa do administrador", question, answer, keywords });
    localStorage.setItem("smartKnowledge", JSON.stringify(knowledge));
    if (window.SmartBackend?.configured) {
      try {
        await window.SmartBackend.saveKnowledge({ title: `Conversa salva: ${question.slice(0, 55)}`, category: "Conversa do administrador", question, answer, keywords });
      } catch (error) {
        console.error(error);
        showAdminToast("Conversa salva localmente, mas não foi sincronizada.");
        return;
      }
    }
    renderCosmoContexts();
    showAdminToast("Conversa salva no contexto do Cosmo.");
  });

  const renderAdminUsers = async () => {
    const users = window.SmartBackend?.configured
      ? await window.SmartBackend.listUsers()
      : JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
    const target = document.getElementById("adminUsersList");
    target.innerHTML = users.length ? users.map((user) => `<article><span><b>${escapeAdminHtml(user.name)}</b><small>${escapeAdminHtml(user.email)} · ${user.role === "admin" ? "Administrador" : "Coordenador"}</small></span><button type="button" data-delete-user="${user.id}">Excluir</button></article>`).join("") : `<article><span><b>Nenhum usuário adicional</b><small>Cadastre coordenadores ou outros administradores pelo formulário.</small></span></article>`;
    target.querySelectorAll("[data-delete-user]").forEach((button) => button.addEventListener("click", async () => {
      try {
        if (window.SmartBackend?.configured) await window.SmartBackend.deleteUser(button.dataset.deleteUser);
        else localStorage.setItem(USERS_KEY, JSON.stringify(users.filter((user) => user.id !== button.dataset.deleteUser)));
        await renderAdminUsers();
        showAdminToast("Usuário removido.");
      } catch (error) {
        console.error(error);
        showAdminToast("Não foi possível remover o usuário.");
      }
    }));
  };


  const renderAdminSuggestions = async () => {
    const suggestions = window.SmartBackend?.configured
      ? await window.SmartBackend.listSuggestions()
      : JSON.parse(localStorage.getItem(SUGGESTIONS_KEY) || "[]").sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const target = document.getElementById("adminSuggestionsList");
    target.innerHTML = suggestions.length ? suggestions.map((item) => `<article class="suggestion-admin-item"><span><em>${escapeAdminHtml(item.type)}</em><b>${escapeAdminHtml(item.name)}</b><small>${new Date(item.created_at || item.createdAt).toLocaleString("pt-BR")}</small><p>${escapeAdminHtml(item.description)}</p></span><button type="button" data-delete-suggestion="${item.id}">Excluir</button></article>`).join("") : `<article><span><b>Nenhuma sugestão recebida</b><small>As mensagens enviadas pelos operadores aparecerão somente aqui.</small></span></article>`;
    target.querySelectorAll("[data-delete-suggestion]").forEach((button) => button.addEventListener("click", async () => {
      try {
        if (window.SmartBackend?.configured) await window.SmartBackend.deleteSuggestion(button.dataset.deleteSuggestion);
        else localStorage.setItem(SUGGESTIONS_KEY, JSON.stringify(suggestions.filter((item) => item.id !== button.dataset.deleteSuggestion)));
        await renderAdminSuggestions();
        showAdminToast("Sugestão removida.");
      } catch (error) {
        console.error(error);
        showAdminToast("Não foi possível remover a sugestão.");
      }
    }));
  };

  renderAdminFiles();
  renderCosmoContexts();
  renderAdminMedia("risk-map", "riskMapAdminList").catch(() => showAdminToast("Não foi possível carregar os mapas."));
  renderAdminMedia("news", "newsAdminList").catch(() => showAdminToast("Não foi possível carregar as novidades."));
  renderAdminManuals().catch(() => showAdminToast("Não foi possível carregar os manuais neste navegador."));
  renderAdminUsers().catch(() => showAdminToast("Não foi possível carregar os usuários."));
  renderAdminSuggestions().catch(() => showAdminToast("Não foi possível carregar as sugestões."));
}
