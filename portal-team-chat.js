(() => {
  const el = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const button = (label, className) => {
    const element = el("button",label,className);
    element.type = "button";
    return element;
  };
  function makeDialog(label) {
    const dialog = el("dialog",null,"ops-panel content-add-dialog team-chat-dialog");
    dialog.setAttribute("aria-label",label);
    const heading = el("div",null,"ops-dialog-header");
    const title = el("h2",label);
    const close = button("×","ops-close");
    close.setAttribute("aria-label","Fechar");
    close.onclick = () => dialog.close();
    heading.append(title,close);
    dialog.append(heading);
    document.body.append(dialog);
    return {dialog,title};
  }

  function operationMenu(profile) {
    const fab = el("div",null,"team-fab");
    const menu = el("div",null,"team-fab-menu");
    menu.hidden = true;
    const toggle = button("•••","team-toggle");
    toggle.setAttribute("aria-label","Atalhos do portal");
    toggle.setAttribute("aria-expanded","false");
    const setOpen = value => {
      menu.hidden = !value;
      toggle.setAttribute("aria-expanded",String(value));
      toggle.textContent = value ? "×" : "•••";
    };
    toggle.onclick = () => setOpen(menu.hidden);
    if (window.SmartPortal.permitted("analista",profile)) {
      const cosmo = button("Cosmo");
      cosmo.onclick = () => { setOpen(false); openCosmo(); };
      menu.append(cosmo);
    }
    const notes = button("Anotações");
    notes.onclick = () => {
      setOpen(false);
      openNotes();
    };
    menu.append(notes);
    fab.append(menu,toggle);
    document.body.append(fab);
    return {menu,closeMenu:() => setOpen(false)};
  }

  let cosmoDialog;
  function openCosmo() {
    if (cosmoDialog) { cosmoDialog.showModal(); return; }
    const {dialog} = makeDialog("Cosmo");
    cosmoDialog = dialog;
    const history = [];
    const messages = el("div",null,"team-messages");
    messages.setAttribute("aria-live","polite");
    messages.append(el("p","Olá. Como posso ajudar?"));
    const form = el("form");
    form.innerHTML = '<label>Pergunte ao Cosmo<input name="question" autocomplete="off" maxlength="1000" required></label><button type="submit">Enviar</button>';
    dialog.append(messages,form);
    form.onsubmit = async event => {
      event.preventDefault();
      const input = form.elements.question;
      const question = input.value.trim();
      if (!question) return;
      const submit = form.querySelector("button");
      messages.append(el("p",question,"sent"));
      messages.scrollTop = messages.scrollHeight;
      input.value = "";
      submit.disabled = true;
      let answer;
      try {
        answer = await window.SmartBackend.askCosmo(question,history.slice(-12));
        if (answer) history.push({role:"user",text:question},{role:"assistant",text:answer});
      } catch (error) { console.error("Cosmo nos atalhos",error); }
      messages.append(el("p",answer || "No momento não consigo responder a pergunta. Tente novamente mais tarde."));
      messages.scrollTop = messages.scrollHeight;
      submit.disabled = false;
      if (dialog.open) input.focus();
    };
    dialog.showModal();
  }

  let notesDialog;
  function openNotes() {
    if (notesDialog) {
      notesDialog.render();
      notesDialog.dialog.showModal();
      return;
    }
    const {dialog} = makeDialog("Anotações");
    const form = el("form");
    form.innerHTML = '<label>Tipo<select name="type"><option value="free">Nota livre</option><option value="plate">Por placa</option></select></label><fieldset hidden><legend>Informações do veículo</legend><div class="ops-form-grid"><label>Placa<input name="plate" maxlength="8"></label><label>Data<input name="date" type="date"></label><label>Hora<input name="time" type="time"></label></div></fieldset><label>Observação<textarea name="text" rows="3" required></textarea></label><button type="submit">Salvar anotação</button>';
    const list = el("div",null,"ops-list");
    dialog.append(form,list);
    const key = "smartQuickNotesV1";
    const getNotes = () => {
      try { return JSON.parse(localStorage.getItem(key) || "[]"); }
      catch { return []; }
    };
    const save = entries => localStorage.setItem(key,JSON.stringify(entries));
    const fields = form.querySelector("fieldset");
    form.elements.type.onchange = () => {
      const byPlate = form.elements.type.value === "plate";
      fields.hidden = !byPlate;
      fields.disabled = !byPlate;
      for (const input of fields.querySelectorAll("input")) input.required = byPlate;
    };
    function render() {
      const entries = getNotes();
      list.replaceChildren();
      if (!entries.length) list.append(el("p","Nenhuma anotação salva."));
      for (const note of entries) {
        const item = el("article");
        const remove = button("×","ops-close");
        remove.setAttribute("aria-label","Excluir anotação");
        remove.onclick = () => { save(entries.filter(entry => entry.id !== note.id)); render(); };
        item.append(el("strong",note.type === "plate" ? note.plate : "Nota livre"),
          el("small",note.type === "plate" ? note.date + " · " + note.time : new Date(note.createdAt).toLocaleString("pt-BR")),
          el("p",note.text || note.observation),remove);
        list.append(item);
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      const data = new FormData(form);
      const text = data.get("text").trim();
      if (!text) return;
      const type = data.get("type");
      const note = { id:crypto.randomUUID(), type, createdAt:Date.now() };
      if (type === "plate") {
        Object.assign(note,{plate:data.get("plate").trim().toUpperCase(),date:data.get("date"),time:data.get("time"),observation:text});
      } else note.text = text;
      save([note,...getNotes()]);
      form.reset();
      form.elements.type.onchange();
      render();
    };
    notesDialog = {dialog,render};
    form.elements.type.onchange();
    render();
    dialog.showModal();
  }

  window.SmartPortal.ready.then(session => {
    if (!session) return;
    const db = window.SmartBackend.client;
    const existingMenu = document.getElementById("workspaceFabMenu");
    const workspace = existingMenu ? {
      menu:existingMenu,
      closeMenu() {
        const toggle = document.getElementById("workspaceFabToggle");
        existingMenu.hidden = true;
        toggle.textContent = "•••";
        toggle.setAttribute("aria-expanded","false");
        for (const panel of document.querySelectorAll("#floatingCosmoPanel,#floatingNotesPanel")) panel.hidden = true;
      }
    } : operationMenu(session.profile);
    const entry = button("Chat interno");
    workspace.menu.append(entry);

    const {dialog,title} = makeDialog("Chat interno");
    const back = button("← Contatos","ops-secondary");
    const status = el("p");
    status.setAttribute("role","status");
    const contacts = el("div",null,"team-contacts");
    const messages = el("div",null,"team-messages");
    messages.setAttribute("aria-label","Mensagens");
    messages.tabIndex = 0;
    const form = el("form");
    form.innerHTML = '<label>Mensagem<textarea name="body" rows="2" maxlength="2000" required></textarea></label><button type="submit">Enviar</button>';
    dialog.append(back,status,contacts,messages,form);
    const roles = {admin:"Administração",coordinator:"Coordenação",supervisor:"Supervisão",operator:"Operação"};
    let peer = null;
    let currentMessages = "";
    let request = 0;
    const value = ({data,error}) => {
      if (error) throw error;
      return data;
    };
    async function refresh() {
      const token = ++request;
      const active = peer;
      try {
        if (!active) {
          const rows = value(await db.rpc("team_chat_contacts"));
          if (token !== request || !dialog.open) return;
          const focused = document.activeElement?.dataset.contact;
          contacts.replaceChildren();
          for (const contact of rows) {
            const control = button(contact.name + " · " + (roles[contact.role] || contact.role) + (contact.online ? " · Disponível" : " · Offline"),"ops-secondary");
            control.dataset.contact = contact.id;
            control.onclick = () => show(contact);
            contacts.append(control);
            if (focused === contact.id) control.focus();
          }
          status.textContent = rows.length ? "" : "Nenhum contato disponível no momento.";
          return;
        }
        const own = session.user.id;
        const rows = value(await db.from("team_chat_messages")
          .select("id,sender_id,body,created_at")
          .or("and(sender_id.eq." + own + ",recipient_id.eq." + active.id + "),and(sender_id.eq." + active.id + ",recipient_id.eq." + own + ")")
          .order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100));
        if (token !== request || !dialog.open) return;
        const key = rows.map(row => row.id).join(",");
        if (currentMessages !== key) {
          const follow = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40;
          const initial = currentMessages === null;
          currentMessages = key;
          messages.replaceChildren(...rows.reverse().map(row => {
            const sent = row.sender_id === own;
            const bubble = el("p", (sent ? "Você" : active.name) + " · " +
              new Date(row.created_at).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"}) + "\n" + row.body, sent ? "sent" : "");
            return bubble;
          }));
          if (follow || initial) messages.scrollTop = messages.scrollHeight;
        }
        status.textContent = rows.length ? "" : "Comece a conversa enviando uma mensagem.";
      } catch (error) {
        if (token === request && dialog.open) {
          console.error("Chat interno",error);
          status.textContent = "O chat interno está indisponível no momento.";
        }
      }
    }
    function show(contact) {
      peer = contact;
      title.textContent = peer ? peer.name : "Chat interno";
      back.hidden = messages.hidden = form.hidden = !peer;
      contacts.hidden = Boolean(peer);
      contacts.replaceChildren();
      messages.replaceChildren();
      currentMessages = null;
      status.textContent = "Carregando…";
      refresh();
      if (peer) form.elements.body.focus();
    }
    back.onclick = () => { form.reset(); show(null); };
    entry.onclick = () => {
      workspace.closeMenu();
      dialog.showModal();
      show(null);
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const input = form.elements.body;
      const message = input.value.trim();
      if (!peer || !message) return;
      const recipient = peer.id;
      const submit = form.querySelector("button");
      submit.disabled = true;
      try {
        value(await db.rpc("team_chat_send",{peer:recipient,message}));
        if (peer?.id === recipient) {
          input.value = "";
          await refresh();
        }
      } catch (error) {
        if (dialog.open && peer?.id === recipient) status.textContent = error.message || "Não foi possível enviar.";
      } finally { submit.disabled = false; }
    };
    dialog.addEventListener("close",() => { request++; peer = null; form.reset(); });
    const heartbeat = () => {
      if (document.visibilityState === "visible") db.rpc("team_chat_heartbeat").then(({error}) => {
        if (error) console.error("Presença do chat interno",error);
      });
    };
    heartbeat();
    window.setInterval(heartbeat,30000);
    window.setInterval(() => { if (dialog.open && document.visibilityState === "visible") refresh(); },5000);
    document.addEventListener("visibilitychange",heartbeat);
  }).catch(error => console.error("Atalhos do portal",error));
})();
