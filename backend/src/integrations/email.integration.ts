export interface EmailProvider {
  send(to: string, subject: string, body: string): Promise<{ messageId: string }>;
}

export const mockEmailProvider: EmailProvider = {
  async send(to, subject) {
    console.log(`[Integration:Email] Sending "${subject}" to ${to}`);
    return { messageId: `msg_${Date.now()}` };
  },
};
