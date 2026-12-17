const receiptMethods = { pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro" };
const receiptDateFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "short"
});

function receiptDate(value) {
  return value ? receiptDateFormat.format(new Date(value)) : "Não registrada";
}

function receiptMoney(value) {
  return value == null ? "Não informado" : quoteMoney(value);
}

function receiptDetails(appointment) {
  const { clientes: client, apartamentos: apartment } = appointment;
  const street = appointment.endereco || apartment?.endereco || client?.endereco;
  const addressParts = [];
  for (const part of [street, apartment?.edificio, apartment?.nome, appointment.bairro, appointment.cidade]) {
    const text = part?.trim();
    if (text && !addressParts.some(previous => previous.toLowerCase() === text.toLowerCase())) {
      addressParts.push(text);
    }
  }
  return {
    number: String(appointment.recibo_numero).padStart(4, "0") + "/" + appointment.recibo_ano,
    name: client?.nome || apartment?.contato_nome || apartment?.nome || "",
    phone: client?.telefone || apartment?.contato_telefone || "",
    address: addressParts.join(" · ") || "Não informado",
    serviceDate: receiptDate(appointment.inicio_em),
    paymentDate: receiptDate(appointment.pago_em),
    method: receiptMethods[appointment.forma_pagamento],
    total: receiptMoney(appointment.valor)
  };
}

function receiptWhatsAppUrl(receipt) {
  const digits = receipt.phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return "";
  const phone = digits.length <= 11 ? "55" + digits : digits;
  const greeting = receipt.name ? `Olá, ${receipt.name}!` : "Olá!";
  const text = [
    `${greeting} Aqui é da Bez Clean. Seu pagamento foi confirmado!`, "",
    `*Recibo nº ${receipt.number}*`,
    `Serviço realizado em ${receipt.serviceDate}`,
    `Data do pagamento: ${receipt.paymentDate}`,
    `*Valor pago:* ${receipt.total} (${receipt.method})`, "",
    "Obrigada por escolher a Bez Clean!",
    "_Recibo de serviço. Não substitui a nota fiscal._"
  ].join("\n");
  const url = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    ? "https://wa.me/" + phone + "?text="
    : "https://web.whatsapp.com/send?phone=" + phone + "&text=";
  return url + encodeURIComponent(text);
}

function receiptHtml(appointment, receipt) {
  const items = appointment.agendamento_itens?.length ? appointment.agendamento_itens : [{
    nome: appointment.descricao_servico || "Serviço prestado",
    quantidade: 1,
    valor_unitario: appointment.valor,
    valor_total: appointment.valor
  }];
  const rows = items.map(item => {
    const quantity = Number(item.quantidade) || 1;
    const unitPrice = item.valor_unitario ?? (item.valor_total == null ? null : item.valor_total / quantity);
    const total = item.valor_total ?? (unitPrice == null ? null : unitPrice * quantity);
    return `<tr><td>${escapeHtml(item.nome)} <small>× ${quantity}</small></td>
      <td>${receiptMoney(unitPrice)}</td><td>${receiptMoney(total)}</td></tr>`;
  }).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Recibo Bez Clean — ${escapeHtml(receipt.number.replace("/", "-"))}</title>
<style>
@page{size:A4;margin:12mm}
*{box-sizing:border-box}
html,body{color-scheme:light;background:#fff;color:#17324d}
body{margin:0;font:14px/1.45 Arial,sans-serif;overflow-wrap:anywhere}
header{display:flex;align-items:center;gap:14px;padding-bottom:16px;border-bottom:2px solid #0d609c}
header img{width:58px;height:58px;object-fit:contain}
h1,h2{color:#0b3867;margin:0}h1{font-size:24px}h2{font-size:16px;margin-bottom:8px}
p{margin:0 0 8px}header p{margin:0}
dl{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:16px 0}
dl div{border:1px solid #d4e7ef;padding:8px 10px;border-radius:8px}
dt,th,small,.footer{color:#526c80}dd{margin:2px 0 0;font-weight:bold}
.address{grid-column:1/-1}
table{width:100%;border-collapse:collapse}
th,td{border-bottom:1px solid #d4e7ef;padding:8px;text-align:right}
th:first-child,td:first-child{text-align:left}
td:nth-child(n+2){white-space:nowrap}
tr,.payment,.footer{break-inside:avoid}
.payment{margin:16px 0;text-align:right}.payment strong{font-size:20px;color:#0b3867}
.footer{margin-top:18px;padding-top:10px;border-top:1px solid #d4e7ef;text-align:center;font-size:11px}
.footer strong{display:block;color:#0b3867}.footer a{color:#0b6097}
@media screen{body{max-width:794px;margin:auto;padding:20px}}
@media screen and (max-width:400px){body{padding:12px}h1{font-size:20px}th,td{padding:6px}}
</style></head><body>
<header>${pdfLogo}<div><h1>Recibo nº ${escapeHtml(receipt.number)}</h1><p>Recibo de serviço</p></div></header>
<dl>
  <div><dt>Cliente</dt><dd>${escapeHtml(receipt.name || "Não informado")}</dd></div>
  <div><dt>Data do serviço</dt><dd>${escapeHtml(receipt.serviceDate)}</dd></div>
  <div><dt>Data do pagamento</dt><dd>${escapeHtml(receipt.paymentDate)}</dd></div>
  <div><dt>Forma de pagamento</dt><dd>${escapeHtml(receipt.method)}</dd></div>
  <div class="address"><dt>Endereço</dt><dd>${escapeHtml(receipt.address)}</dd></div>
</dl>
<h2>Serviços prestados</h2>
<table><thead><tr><th scope="col">Serviço</th><th scope="col">Valor unitário</th><th scope="col">Total</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="payment">Total pago <strong>${receipt.total}</strong></div>
<p>Obrigada por escolher a Bez Clean!</p>
<p>Este recibo de serviço não substitui a nota fiscal.</p>
${pdfFooter({ receipt: true })}
</body></html>`;
}

function openReceiptPreview(appointment) {
  const receipt = receiptDetails(appointment);
  openPdfPreview(receiptHtml(appointment, receipt), {
    title: "Recibo",
    clientName: receipt.name,
    whatsAppUrl: receiptWhatsAppUrl(receipt)
  });
}
