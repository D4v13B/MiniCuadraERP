import nodemailer from 'nodemailer';
import { env } from '../env.js';

const transport = nodemailer.createTransport({ host: env.smtp.host, port: env.smtp.port, secure: false, ignoreTLS: true });

export async function sendMail(to: string, subject: string, html: string) {
  return transport.sendMail({ from: env.smtp.from, to, subject, html });
}
