export interface Email {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}

export type SendEmail = (email: Email) => Promise<void>;

/** Sends through Resend's HTTP API. Throws when Resend doesn't accept the email. */
export const resendSender =
  (apiKey: string): SendEmail =>
  async (email) => {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(email),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Resend answered ${response.status}: ${await response.text()}`);
  };

/** Local development without a Resend key: prints the email, links included. */
export const consoleSender: SendEmail = async ({ from, to, subject, text }) => {
  console.log(`Email from ${from} to ${to}: ${subject}\n${text}`);
};
