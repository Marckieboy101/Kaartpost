/** The emails Kaartpost sends, in Dutch or English (the invitation's own language, data.lg), as plain text plus simple HTML. */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const isEn = (invite) => invite?.data?.lg === "en";
const fmtDate = (iso, en = false) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return "";
  return new Date(iso + "T12:00:00Z").toLocaleDateString(en ? "en-GB" : "nl-NL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};

function layout({ kicker, title, image, paragraphs, button, footer, en = false }) {
  return `<!doctype html><html lang="${en ? "en" : "nl"}"><body style="margin:0;background:#1B201D;padding:32px 12px;font-family:Georgia,'Times New Roman',serif;color:#EFE9DD">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:520px;background:#242A26;border:1px solid #CBAE72;border-radius:16px" cellspacing="0" cellpadding="0"><tr><td style="padding:36px 30px;text-align:center">
<p style="margin:0 0 6px;font-family:Arial,sans-serif;font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#CBAE72">${esc(kicker)}</p>
<h1 style="margin:0 0 18px;font-weight:normal;font-size:30px;line-height:1.2;color:#EFE9DD">${esc(title)}</h1>
${image ? `<p style="margin:0 0 22px"><a href="${esc(image.href)}"><img src="${esc(image.src)}" width="260" alt="${esc(image.alt)}" style="display:inline-block;width:260px;max-width:100%;height:auto;border:0;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.45)"></a></p>` : ""}
${paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:17px;line-height:1.55;color:#D9D3C5">${p}</p>`).join("\n")}
${button ? `<p style="margin:26px 0 8px"><a href="${esc(button.href)}" style="display:inline-block;background:#CBAE72;color:#1B201D;text-decoration:none;font-family:Arial,sans-serif;font-weight:bold;font-size:15px;padding:13px 26px;border-radius:999px">${esc(button.label)}</a></p>` : ""}
</td></tr></table>
<p style="margin:18px 0 0;font-family:Arial,sans-serif;font-size:12px;color:#A8A392">${footer || (en ? "Sent with Kaartpost" : "Verstuurd met Kaartpost")}</p>
</td></tr></table></body></html>`;
}

/**
 * The invitation itself, to one guest. With previewCid the mail shows a picture of the card
 * (sent along as an inline image); withPdf says the card is attached as a PDF.
 */
export function invitationMail({ invite, guestName, link, replyTo, previewCid, withPdf }) {
  const en = isEn(invite), d = invite.data || {}, host = d.f || (en ? "The host" : "De organisator"), when = fmtDate(d.d, en);
  const title = d.h || (en ? "An invitation" : "Een uitnodiging");
  if (en) {
    const pdfLine = withPdf ? "The card is also attached as a PDF, to keep or to print." : "";
    return {
      to: null, replyTo, fromName: `${host} via Kaartpost`,
      subject: `You've got mail: ${title}`,
      text: `${guestName ? `Dear ${guestName},` : "Hi,"}\n\n${host} has sent you an invitation${when ? ` for ${when}` : ""}.\nOpen the envelope and break the seal:\n${link}\n\nYou can let them know right away whether you're coming.\n${pdfLine ? `\n${pdfLine}\n` : ""}`,
      html: layout({
        en, kicker: "You've got mail",
        title,
        image: previewCid ? { src: `cid:${previewCid}`, href: link, alt: `The card: ${title}` } : null,
        paragraphs: [
          `${guestName ? `Dear ${esc(guestName)},` : "Hi,"}`,
          `${esc(host)} has sent you an invitation${when ? ` for <b>${esc(when)}</b>` : ""}. Open the envelope and break the seal. You can let them know right away whether you're coming.`,
          ...(pdfLine ? [`<span style="font-size:15px;color:#A8A392">${pdfLine}</span>`] : []),
        ],
        button: { href: link, label: "Open your envelope" },
        footer: `Sent by ${esc(host)} with Kaartpost. If you reply to this email, your message goes to ${esc(host)}.`,
      }),
    };
  }
  const pdfLine = withPdf ? "De kaart zit ook als pdf in de bijlage, om te bewaren of te printen." : "";
  return {
    to: null, replyTo, fromName: `${host} via Kaartpost`,
    subject: `Er is post voor je: ${title}`,
    text: `${guestName ? `Lieve ${guestName},` : "Hoi,"}\n\n${host} heeft je een uitnodiging gestuurd${when ? ` voor ${when}` : ""}.\nOpen de envelop en breek het zegel:\n${link}\n\nJe kunt daar ook meteen laten weten of je komt.\n${pdfLine ? `\n${pdfLine}\n` : ""}`,
    html: layout({
      kicker: "Je hebt post",
      title,
      image: previewCid ? { src: `cid:${previewCid}`, href: link, alt: `De kaart: ${title}` } : null,
      paragraphs: [
        `${guestName ? `Lieve ${esc(guestName)},` : "Hoi,"}`,
        `${esc(host)} heeft je een uitnodiging gestuurd${when ? ` voor <b>${esc(when)}</b>` : ""}. Open de envelop en breek het zegel. Je kunt daar ook meteen laten weten of je komt.`,
        ...(pdfLine ? [`<span style="font-size:15px;color:#A8A392">${pdfLine}</span>`] : []),
      ],
      button: { href: link, label: "Open je envelop" },
      footer: `Verstuurd door ${esc(host)} met Kaartpost. Beantwoord je deze mail, dan komt je bericht bij ${esc(host)} terecht.`,
    }),
  };
}

/** To the maker, right after creating the invitation: the secret owner link, so it is never lost. */
export function ownerLinkMail({ invite, ownerLink, guestLink }) {
  const en = isEn(invite), title = invite.data?.h || (en ? "your invitation" : "je uitnodiging");
  if (en) return {
    to: null, fromName: "Kaartpost",
    subject: `Your management link for ${title}`,
    text: `Your invitation "${title}" is ready.\n\nShare this link with your guests:\n${guestLink}\n\nWith this management link you can see who's coming. Keep it safe and don't share it with anyone:\n${ownerLink}\n`,
    html: layout({
      en, kicker: "Keep this email",
      title,
      paragraphs: [
        `Your invitation is ready. This is the link you share with your guests:<br><a href="${esc(guestLink)}" style="color:#CBAE72">${esc(guestLink)}</a>`,
        "With the button below you can see who's coming and change the invitation. That link is just for you: don't share it with anyone.",
      ],
      button: { href: ownerLink, label: "To your reply list" },
    }),
  };
  return {
    to: null, fromName: "Kaartpost",
    subject: `Je beheerlink voor ${title}`,
    text: `Je uitnodiging "${title}" staat klaar.\n\nDeel deze link met je gasten:\n${guestLink}\n\nMet deze beheerlink zie je wie er komt. Bewaar hem en deel hem met niemand:\n${ownerLink}\n`,
    html: layout({
      kicker: "Bewaar deze mail",
      title,
      paragraphs: [
        `Je uitnodiging staat klaar. Deze link deel je met je gasten:<br><a href="${esc(guestLink)}" style="color:#CBAE72">${esc(guestLink)}</a>`,
        "Met de knop hieronder zie je wie er komt en pas je de uitnodiging aan. Die link is alleen voor jou: deel hem met niemand.",
      ],
      button: { href: ownerLink, label: "Naar je antwoordenlijst" },
    }),
  };
}

/** To the maker, whenever a guest replies. */
export function rsvpNoticeMail({ invite, reply, dashLink, totals }) {
  const en = isEn(invite), title = invite.data?.h || (en ? "your invitation" : "je uitnodiging");
  if (en) {
    const what = reply.coming ? `is coming${reply.count > 1 ? ` with ${reply.count} people` : ""}` : "unfortunately can't make it";
    return {
      to: null, fromName: "Kaartpost",
      subject: `${reply.name} ${reply.coming ? "is coming" : "isn't coming"}: ${title}`,
      text: `${reply.name} ${what}.${reply.note ? `\nNote: ${reply.note}` : ""}\n\nSo far: ${totals.coming} yes, ${totals.notComing} no, ${totals.people} people.\n${dashLink}\n`,
      html: layout({
        en, kicker: "New reply",
        title: `${reply.name} ${what}`,
        paragraphs: [
          ...(reply.note ? [`<i>“${esc(reply.note)}”</i>`] : []),
          `So far for ${esc(title)}: <b>${totals.coming}</b> yes, <b>${totals.notComing}</b> no, <b>${totals.people}</b> people in total.`,
        ],
        button: { href: dashLink, label: "See all replies" },
      }),
    };
  }
  const what = reply.coming ? `komt${reply.count > 1 ? ` met ${reply.count} personen` : ""}` : "kan er helaas niet bij zijn";
  return {
    to: null, fromName: "Kaartpost",
    subject: `${reply.name} ${reply.coming ? "komt" : "komt niet"}: ${title}`,
    text: `${reply.name} ${what}.${reply.note ? `\nOpmerking: ${reply.note}` : ""}\n\nTot nu toe: ${totals.coming} ja, ${totals.notComing} nee, ${totals.people} personen.\n${dashLink}\n`,
    html: layout({
      kicker: "Nieuw antwoord",
      title: `${reply.name} ${what}`,
      paragraphs: [
        ...(reply.note ? [`<i>“${esc(reply.note)}”</i>`] : []),
        `Tot nu toe voor ${esc(title)}: <b>${totals.coming}</b> ja, <b>${totals.notComing}</b> nee, <b>${totals.people}</b> personen in totaal.`,
      ],
      button: { href: dashLink, label: "Bekijk alle antwoorden" },
    }),
  };
}
