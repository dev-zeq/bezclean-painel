// Liga as visões da proposta às operações do controlador da Agenda.
function initializeAgendaChrome() {
  $("previousDay").innerHTML = BezIcons.get("arrowLeft");
  $("nextDay").innerHTML = BezIcons.get("arrowRight");
  $("mobileFabBtn").innerHTML = BezIcons.get("plus") + "<span>Novo</span>";

  const themeButton = $("themeToggleBtn");
  const updateThemeButton = theme => {
    const dark = theme === "dark";
    themeButton.innerHTML = BezIcons.get(dark ? "sun" : "moon") + "<span>" + (dark ? "Tema claro" : "Tema escuro") + "</span>";
    themeButton.setAttribute("aria-pressed", String(dark));
  };
  updateThemeButton(BezTheme.init());
  BezTheme.onChange(updateThemeButton);
  themeButton.addEventListener("click", () => BezTheme.toggleTheme());

  initializeAgendaMenu();
}

/** Menu "⋯" com as opções pouco usadas (bloquear horário, apartamentos, lixeira, tema). */
function initializeAgendaMenu() {
  const wrap = $("agendaMore"), button = $("agendaMoreBtn"), menu = $("agendaMoreMenu");
  button.innerHTML = BezIcons.get("more");
  menu.querySelectorAll("[data-icon]").forEach(item => {
    item.innerHTML = BezIcons.get(item.dataset.icon) + "<span>" + item.textContent + "</span>";
  });
  const items = () => Array.from(menu.querySelectorAll("[role=menuitem]"));
  const open = () => { menu.hidden = false; button.setAttribute("aria-expanded", "true"); items()[0]?.focus(); };
  const close = (focusButton = false) => {
    if (menu.hidden) return;
    menu.hidden = true; button.setAttribute("aria-expanded", "false");
    if (focusButton) button.focus();
  };
  button.addEventListener("click", () => (menu.hidden ? open() : close()));
  // Escolher uma opção fecha o menu; o tema fica aberto para ver a troca acontecer.
  menu.addEventListener("click", event => { const item = event.target.closest("[role=menuitem]"); if (item && item.id !== "themeToggleBtn") close(); });
  document.addEventListener("click", event => { if (!wrap.contains(event.target)) close(); });
  wrap.addEventListener("keydown", event => {
    if (event.key === "Escape") { close(true); return; }
    if (menu.hidden || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const list = items(), i = list.indexOf(document.activeElement);
    list[(i + (event.key === "ArrowDown" ? 1 : list.length - 1)) % list.length].focus();
  });

  // No celular o menu fica no cabeçalho, ao lado de "Sair"; no computador, ao lado de "Novo agendamento".
  const home = wrap.parentElement, slot = document.querySelector("header.top #signOutBtn");
  const mobile = window.matchMedia("(max-width: 768px)");
  const place = () => {
    close();
    if (mobile.matches && slot) slot.before(wrap);
    else home.prepend(wrap);
    wrap.classList.toggle("in-header", mobile.matches && !!slot);
  };
  place();
  mobile.addEventListener("change", place);
}

function renderAgendaChrome(start, end) {
  $("rangeTitle").textContent = {
    day: BezTime.formatDayTitle,
    week: BezTime.formatWeekRange,
    month: BezTime.formatMonthTitle
  }[calendarMode](start, end);
  $("rangeSub").textContent = calendarMode === "day" && dateKey(currentDate) === dateKey(new Date()) ? "Hoje" : "";
  document.querySelectorAll("[data-view-mode]").forEach(button => {
    const active = button.dataset.viewMode === calendarMode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function selectedAgendaDay() {
  return calendarMode === "month" ? selectedMonthDay || dateKey(currentDate) : dateKey(currentDate);
}

function openAgendaBlock() {
  $("blockForm").reset();
  $("blockDate").value = selectedAgendaDay();
  message("blockMessage", "");
  $("blockDialog").showModal();
}

// A cidade é sempre confirmada pela equipe. Uma pesquisa textual de mapa não prova o destino.
function openQuickNavigation(event) {
  const existing = document.getElementById("quickNavigationDialog");
  if (existing) existing.remove();
  const dialog = document.createElement("dialog");
  dialog.id = "quickNavigationDialog";
  dialog.innerHTML = '<form class="modal-card compact" method="dialog">' +
    '<div class="modal-heading"><div><p class="eyebrow">ENDEREÇO DO ATENDIMENTO</p><h2>Abrir no mapa</h2></div><button class="icon-button" value="cancel" aria-label="Fechar">×</button></div>' +
    '<p>Confira rua, número e cidade antes de sair. A busca pode mostrar mais de um resultado.</p>' +
    '<div class="form-grid"><label class="full">Endereço<input name="address" required></label>' +
    '<label class="full">Cidade<input name="city" required placeholder="Ex.: Camboriú"></label></div>' +
    '<p class="form-message" role="status"></p>' +
    '<div class="modal-actions wrap"><button type="button" class="secondary" data-app="maps">Google Maps</button>' +
    '<button type="button" class="primary" data-app="waze">Waze</button></div></form>';
  document.body.append(dialog);
  const address = dialog.querySelector('[name="address"]');
  const city = dialog.querySelector('[name="city"]');
  const value = event.endereco || event.apartamentos?.endereco || "";
  address.value = [value, event.bairro].filter(Boolean).join(", ");
  // Não usar cidade do cadastro do cliente: o serviço pode ser em outro endereço.
  const detected = event.cidade || (value && AgendaCore.detectCity(value)?.name) || "";
  city.value = detected;
  dialog.querySelectorAll('[data-app]').forEach(button => button.addEventListener('click', () => {
    if (!address.reportValidity() || !city.reportValidity()) return;
    const query = [address.value.trim(), city.value.trim(), "Brasil"].filter(Boolean).join(", ");
    const url = button.dataset.app === "waze"
      ? "https://waze.com/ul?q=" + encodeURIComponent(query) + "&utm_source=bezclean"
      : UIMapUrl(query);
    window.open(url, "_blank", "noopener,noreferrer");
    dialog.querySelector('[role="status"]').textContent = "Confira o resultado e o ponto no mapa antes de iniciar a rota.";
  }));
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.showModal();
}

function UIMapUrl(query) {
  return BezAgendaUI.shared.mapsUrl(query);
}

function renderAgendaContent(start, state = "ready") {
  const UI = BezAgendaUI;
  const box = $("agendaContent");
  clearTimeout(renderAgendaContent.nextRefresh);
  if (state === "ready") {
    const now = Date.now();
    const boundaries = agendaEvents.map(event => new Date(event.inicio_em).getTime() + 30 * 60000).filter(value => Number.isFinite(value) && value > now);
    if (boundaries.length) {
      renderAgendaContent.nextRefresh = setTimeout(() => renderAgendaContent(start), Math.min(2147483647, Math.min(...boundaries) - now + 50));
    }
  }
  UI.SummaryHeader.render($("summaryContainer"), {
    mode: calendarMode, events: agendaEvents, loading: state === "loading", error: state === "error"
  }, {
    onSelectEvent: openDetails,
    onQuickWhatsApp: event => {
      const phone = event.clientes?.telefone || event.apartamentos?.contato_telefone;
      const url = UI.shared.whatsappUrl(phone, "Olá! Aqui é da Bez Clean, confirmando seu atendimento às " + time(event.inicio_em) + ".");
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    },
    onQuickMap: openQuickNavigation
  });

  if (state === "loading") return UI.StateViews.renderLoading(box);
  if (state === "error") return UI.StateViews.renderError(box, {}, { onRetry: loadAgenda });
  if (calendarMode === "day" && !agendaEvents.length && !agendaBlocks.length) {
    return UI.StateViews.renderEmpty(box, { mode: calendarMode, dateLabel: $("rangeTitle").textContent }, {
      onNewAppointment: () => openNewAppointment(selectedAgendaDay()),
      onBlockTime: () => openAgendaBlock()
    });
  }

  const actions = {
    onSelectEvent: openDetails,
    onSelectSlot: openNewAppointment,
    onOpenDay: key => {
      currentDate = BezTime.parseLocalDate(key);
      setAgendaMode("day");
    },
    onSelectDay: key => {
      selectedMonthDay = key;
      renderAgendaContent(start);
      box.querySelector(".month-cell.is-selected")?.focus();
    }
  };
  const props = { events: agendaEvents, blocks: agendaBlocks, todayKey: dateKey(new Date()) };
  clearTimeout(renderAgendaContent.meioDia);
  if (calendarMode === "day") {
    UI.DayView.render(box, { ...props, date: start }, actions);
    // Hoje, antes do meio-dia: ao dar 12:00 redesenha (Manhã fecha e Tarde abre sozinhas).
    const agora = new Date(), meioDia = new Date(agora);
    meioDia.setHours(12, 0, 0, 0);
    if (dateKey(start) === props.todayKey && agora < meioDia) {
      renderAgendaContent.meioDia = setTimeout(() => {
        if (calendarMode === "day" && dateKey(start) === dateKey(new Date())) renderAgendaContent(start);
      }, meioDia - agora + 1000);
    }
  } else if (calendarMode === "week") {
    UI.WeekView.render(box, { ...props, startDate: start }, actions);
  } else {
    UI.MonthView.render(box, { ...props, monthDate: start, selectedDateKey: selectedAgendaDay() }, actions);
  }
}

