/* Direcciones rechazadas en un aviso de «correo no entregado», con el motivo en claro. */
export type Bounce = { email: string; reason: string };

function reasonFor(text: string): string {
  if (/\b4\.2\.2\b|\b5\.2\.2\b|over quota|mailbox (is )?full|inbox (is )?full|out of storage/i.test(text)) return "Buzón lleno";
  if (/sender address blocked|outgoing rate|5\.1\.8/i.test(text)) return "Zoho tenía bloqueado el envío";
  if (/\b5\.1\.[012]\b|does not exist|user unknown|no such user|domain not found/i.test(text)) return "La dirección no existe";
  if (/\b5\.7\.\d+\b|spam|blocked/i.test(text)) return "Rechazado por el filtro del destinatario";
  return "Devuelto por el servidor del destinatario";
}

export function bouncedAddresses(text: string): Bounce[] {
  // Avisos de «todavía lo estoy intentando»: no es una devolución.
  if (/warning message only|status notification \(delay\)|action:\s*delayed/i.test(text)) return [];
  const found = new Set<string>();
  const patterns = [
    /Final-Recipient:\s*rfc822;\s*<?([^\s<>;,\[\]]+@[^\s<>;,\[\]]+)/gi,
    /([^\s<>;,\[\]:]+@[^\s<>;,\[\]]+)\s*,\s*ERROR CODE/gi,
    /following address(?:\(es\)|es)?:?\s*<?([^\s<>;,\[\]]+@[^\s<>;,\[\]]+)/gi,
  ];
  for (const re of patterns) for (const m of text.matchAll(re)) found.add(m[1].replace(/\.$/, "").toLowerCase());
  return [...found].map((email) => ({ email, reason: reasonFor(text) }));
}
