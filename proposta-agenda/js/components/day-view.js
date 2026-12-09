(function (root) {
  "use strict";

  const T = root.BezTime;
  const I = root.BezIcons;
  const UI = (root.BezAgendaUI = root.BezAgendaUI || {});

  function renderEventCard(entry, S) {
    const rangeText = T.hhmm(entry.start) + "–" + T.hhmm(entry.end);

    if (entry.kind === "block") {
      return (
        '<div class="appt-card is-block type-bloqueio pattern-blocked">' +
          '<div class="appt-card-top">' +
            '<span class="appt-time tnum">' + S.esc(rangeText) + "</span>" +
            '<div class="appt-badges">' +
              '<span class="badge-chip badge-type type-bloqueio">' + I.typeIcon("bloqueio") + "<span>Bloqueado</span></span>" +
            "</div>" +
          "</div>" +
          '<div class="appt-card-main">' +
            '<span class="appt-client">Horário indisponível</span>' +
          "</div>" +
          '<p class="appt-service">' + S.esc(entry.item.motivo || "Equipe indisponível neste intervalo") + "</p>" +
        "</div>"
      );
    }

    const ev = entry.item;
    const type = T.typeOf(ev);
    const noonBadge = entry.crossesNoon
      ? '<span class="badge-chip badge-noon-bridge">Manhã → Tarde · até ' + S.esc(T.hhmm(entry.end)) + "</span>"
      : "";
    let wayBadge = "";
    if (type === "estofados" && (ev.status === "agendado" || ev.status === "confirmado")) {
      if (ev.lembrete_caminho_status === "enviado") {
        const sentAt = ev.lembrete_caminho_enviado_em ? T.hhmm(new Date(ev.lembrete_caminho_enviado_em)) : "--:--";
        wayBadge = '<span class="badge-chip way-card-badge is-sent">Aviso enviado às ' + S.esc(sentAt) + "</span>";
      } else if (ev.lembrete_caminho_modo === "atraso") {
        wayBadge = '<span class="badge-chip way-card-badge is-delay">Atraso: previsto ' + S.esc(ev.lembrete_caminho_novo_horario || "--:--") + "</span>";
      } else if (ev.lembrete_caminho_modo === "pausado") {
        wayBadge = '<span class="badge-chip way-card-badge is-paused">Aviso pausado</span>';
      }
    }
    const valueText = Number(ev.valor) ? T.formatMoney(ev.valor) : "Valor a definir";

    return (
      '<button type="button" class="appt-card type-' + type + " st-" + S.esc(ev.status) + '" data-event-id="' + S.esc(ev.id) + '">' +
        '<div class="appt-card-top">' +
          '<span class="appt-time tnum">' + S.esc(rangeText) + "</span>" +
          '<div class="appt-badges">' +
            S.typeBadge(ev) +
            S.statusBadge(ev.status) +
            wayBadge +
            noonBadge +
          "</div>" +
        "</div>" +
        '<div class="appt-card-main">' +
          '<span class="appt-client">' + S.esc(T.eventTitle(ev)) + "</span>" +
          '<span class="appt-price tnum">' + S.esc(valueText) + "</span>" +
        "</div>" +
        '<p class="appt-service">' + S.esc(ev.descricao_servico || "Serviço não detalhado") + "</p>" +
        '<div class="appt-meta-line">' +
          S.cityChip(S.cityOfEvent(ev)) +
          "<span>Toque para ver detalhes</span>" +
        "</div>" +
      "</button>"
    );
  }

  function buildPeriodSequence(entries, carryOverHtml, S) {
    return (carryOverHtml || "") + entries.slice().sort((a, b) => a.startMin - b.startMin).map(entry => renderEventCard(entry, S)).join("");
  }

  /** Período (Manhã/Tarde): o cabeçalho é um botão que recolhe/expande a lista. */
  function periodColumn(S, id, icon, title, hours, pillClass, pill, listHtml, emptyText, collapsed) {
    return (
      '<section class="period-column' + (collapsed ? " is-collapsed" : "") + '" data-period="' + id + '">' +
        '<button type="button" class="period-header period-toggle" aria-expanded="' + !collapsed + '" aria-controls="periodList-' + id + '">' +
          '<span class="period-title">' + I.get(icon) + "<span><h3>" + title + "</h3><span>" + hours + "</span></span></span>" +
          '<span class="period-right">' +
            '<span class="period-pill ' + pillClass + '">' + S.esc(pill) + "</span>" +
            '<svg class="period-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>' +
          "</span>" +
        "</button>" +
        '<div class="period-list" id="periodList-' + id + '"' + (collapsed ? " hidden" : "") + ">" +
          (listHtml || '<p class="appt-service">' + emptyText + "</p>") +
        "</div>" +
      "</section>"
    );
  }

  // Escolha manual de recolher/expandir, por dia e período, enquanto a página estiver aberta.
  const escolhas = new Map();

  /**
   * @component DayView
   * @props { date: Date, events: Array<Appointment>, blocks: Array<Block> }
   * @actions {
   *   onSelectEvent(eventId)
   * }
   * Hoje só o período atual fica aberto; o outro aparece recolhido (toque no cabeçalho para ver).
   */
  UI.DayView = {
    render: function (el, props, actions) {
      const S = UI.shared;
      const now = props.now || new Date();
      const date = props.date || new Date();
      const key = T.dateKey(date);
      const split = T.daySplitForRender(props.events, props.blocks, date);
      const windows = T.computeFreeWindows(props.events, props.blocks, date);

      // Manhã (08h–12h). O quadro "Ocupação do dia" (barra + horários livres) saiu: a equipe usa a lista abaixo.
      const morningActiveCount = split.morning.filter(e => e.kind === "event" && e.active).length;
      const morningBlocksCount = split.morning.filter(e => e.kind === "block").length;
      const morningFree = windows.some(w => w.startMin < T.NOON_MIN);
      const morningPill = morningActiveCount
        ? morningActiveCount + " atendimento" + (morningActiveCount > 1 ? "s" : "")
        : morningBlocksCount ? "Bloqueado" : "Manhã livre";

      const morningHtml = buildPeriodSequence(split.morning, "", S);

      // Tarde (12h–18h) — mostra carryover se algum compromisso da manhã passou de 12:00
      const afternoonActiveCount = split.afternoon.filter(e => e.kind === "event" && e.active).length;
      const carryHtml = split.noonCarryOver.map(co => (
        '<button type="button" class="noon-carryover" ' +
          (co.kind === "event" ? 'data-event-id="' + S.esc(co.id) + '"' : "") + ">" +
          '<div class="noon-carryover-left">' +
            '<span class="noon-carryover-tag">Continua da manhã</span>' +
            '<span class="noon-carryover-text tnum">Ocupado até <strong>' + S.esc(co.untilText) + "</strong> · " + S.esc(co.title) + " (iniciou " + S.esc(co.startedAt) + ")</span>" +
          "</div>" +
          (co.kind === "event" ? '<span class="noon-carryover-action">Abrir</span>' : "") +
        "</button>"
      )).join("");

      const afternoonFree = windows.some(w => w.endMin > T.NOON_MIN);
      let afternoonPill = "Tarde livre";
      if (afternoonActiveCount) {
        afternoonPill = afternoonActiveCount + " atendimento" + (afternoonActiveCount > 1 ? "s" : "");
      } else if (split.noonCarryOver.length) {
        afternoonPill = "Livre após " + split.noonCarryOver[split.noonCarryOver.length - 1].untilText;
      } else if (split.afternoon.some(e => e.kind === "block")) {
        afternoonPill = "Com bloqueio";
      }

      const afternoonHtml = buildPeriodSequence(split.afternoon, carryHtml, S);

      // Hoje só o período em que estamos fica aberto (antes do meio-dia a Manhã, depois a Tarde);
      // o outro aparece recolhido. Outros dias ficam abertos. A escolha manual vale mais.
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const periodoAgora = key === T.dateKey(now) ? (nowMin < T.NOON_MIN ? "manha" : "tarde") : null;
      const collapsed = id => (escolhas.has(key + "|" + id) ? !escolhas.get(key + "|" + id) : periodoAgora !== null && id !== periodoAgora);

      el.innerHTML =
        '<div class="day-shell">' +
          '<div class="day-periods">' +
            periodColumn(S, "manha", "sun", "Manhã", "08:00 – 12:00", morningFree && !morningActiveCount ? "is-free" : "is-busy", morningPill,
              morningHtml, "Nenhum atendimento pela manhã.", collapsed("manha")) +
            periodColumn(S, "tarde", "sunset", "Tarde", "12:00 – 18:00", afternoonFree && !afternoonActiveCount ? "is-free" : "is-busy", afternoonPill,
              afternoonHtml, "Nenhum atendimento à tarde.", collapsed("tarde")) +
          "</div>" +
        "</div>";

      el.querySelectorAll("[data-event-id]").forEach(btn => {
        btn.onclick = () => actions.onSelectEvent && actions.onSelectEvent(btn.dataset.eventId);
      });
      el.querySelectorAll(".period-toggle").forEach(btn => {
        btn.onclick = () => {
          const col = btn.closest("[data-period]");
          const list = col.querySelector(".period-list");
          const abrir = list.hidden;
          list.hidden = !abrir;
          col.classList.toggle("is-collapsed", !abrir);
          btn.setAttribute("aria-expanded", String(abrir));
          escolhas.set(key + "|" + col.dataset.period, abrir);
        };
      });
    }
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
