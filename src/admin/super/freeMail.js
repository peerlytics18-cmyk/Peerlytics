// PEER-66: Brevo can't sign mail for these free domains, so it shows its own brevosend.com
// address as the sender instead (docs/email.md).
const FREE_MAIL = /@(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|aol|proton|protonmail)\.[a-z.]+$/i;
export const isFreeMail = (address) => FREE_MAIL.test(String(address || '').trim());
