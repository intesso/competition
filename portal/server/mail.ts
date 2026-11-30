import nodemailer from 'nodemailer'
import { config } from './config.ts'

let transport: ReturnType<typeof nodemailer.createTransport> | null = null

// Sends an e-mail. Without SMTP_URL nothing is sent: the text goes to the log (trying it on one's own computer).
export async function sendMail (to: string, subject: string, text: string) {
  if (!config.smtpUrl) {
    console.log(`--- e-mail (not sent, SMTP_URL is not set) to ${to}: ${subject}\n${text}\n---`)
    return
  }
  if (!transport) transport = nodemailer.createTransport(config.smtpUrl)
  await transport.sendMail({ from: config.mailFrom, to, subject, text })
}
