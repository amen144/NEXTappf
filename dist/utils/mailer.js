"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MailerServiceError = void 0;
exports.sendEmail = sendEmail;
class MailerServiceError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "MailerServiceError";
    }
}
exports.MailerServiceError = MailerServiceError;
async function sendEmail(to, subject, html) {
    if (process.env.MAILER_SERVICE_ENABLED?.trim().toLowerCase() !== "true") {
        throw new MailerServiceError("Email service is disabled.", 503);
    }
    const serviceUrl = process.env.MAILER_SERVICE_URL?.trim();
    const serviceToken = process.env.MAILER_SERVICE_TOKEN?.trim();
    if (!serviceUrl || !serviceToken) {
        throw new MailerServiceError("Email service is not configured.", 503);
    }
    let endpoint;
    try {
        endpoint = new URL("sendemail", `${serviceUrl.replace(/\/+$/, "")}/`);
    }
    catch {
        throw new MailerServiceError("Email service URL is invalid.", 503);
    }
    const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
    if (endpoint.protocol !== "https:" && !localHosts.has(endpoint.hostname)) {
        throw new MailerServiceError("Email service URL must use HTTPS outside localhost.", 503);
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
        const response = await fetch(endpoint, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${serviceToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ to, subject, html }),
            signal: controller.signal,
        });
        if (!response.ok) {
            throw new MailerServiceError(`Email service returned HTTP ${response.status}.`, 502);
        }
    }
    catch (error) {
        if (error instanceof MailerServiceError) {
            throw error;
        }
        throw new MailerServiceError("Email service is unavailable.", 502);
    }
    finally {
        clearTimeout(timeout);
    }
}
