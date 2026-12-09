import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanInvite } from "../api/_lib/validate.js";
import { invitationMail, ownerLinkMail, rsvpNoticeMail } from "../api/_lib/mails.js";

test("the invitation keeps its language, and only Dutch or English", () => {
  assert.equal(cleanInvite({ h: "Eva", lg: "en" }).lg, "en");
  assert.equal(cleanInvite({ h: "Eva", lg: "nl" }).lg, "nl");
  assert.equal(cleanInvite({ h: "Eva", lg: "fr" }).lg, undefined);
  assert.equal(cleanInvite({ h: "Eva" }).lg, undefined);
});

const inv = (lg) => ({ id: "abc", data: { h: "Eva & Daan", f: "Eva", d: "2027-06-12", ...(lg ? { lg } : {}) } });

test("an English invitation is mailed in English", () => {
  const m = invitationMail({ invite: inv("en"), guestName: "Sam", link: "https://x/u/abc", withPdf: true });
  assert.match(m.subject, /^You've got mail: Eva & Daan/);
  assert.match(m.text, /Dear Sam,/);
  assert.match(m.text, /Saturday,? 12 June 2027/);
  assert.match(m.html, /<html lang="en">/);
  assert.match(m.html, /Open your envelope/);
  assert.match(m.html, /attached as a PDF/);
  assert.doesNotMatch(m.html, /Lieve|envelop</);
});

test("an invitation without a language is mailed in Dutch, as before", () => {
  const m = invitationMail({ invite: inv(), guestName: "Sanne", link: "https://x/u/abc" });
  assert.match(m.subject, /^Er is post voor je/);
  assert.match(m.text, /Lieve Sanne,/);
  assert.match(m.text, /zaterdag 12 juni 2027/);
});

test("the maker's mails follow the invitation's language", () => {
  assert.match(ownerLinkMail({ invite: inv("en"), ownerLink: "o", guestLink: "g" }).subject, /^Your management link/);
  assert.match(ownerLinkMail({ invite: inv("nl"), ownerLink: "o", guestLink: "g" }).subject, /^Je beheerlink/);
  const totals = { coming: 1, notComing: 0, people: 2 };
  const en = rsvpNoticeMail({ invite: inv("en"), reply: { name: "Sam", coming: true, count: 2, note: "" }, dashLink: "d", totals });
  assert.equal(en.subject, "Sam is coming: Eva & Daan");
  assert.match(en.text, /with 2 people/);
  assert.equal(rsvpNoticeMail({ invite: inv("nl"), reply: { name: "Sam", coming: false, count: 0, note: "" }, dashLink: "d", totals }).subject, "Sam komt niet: Eva & Daan");
});
