// onemore-jobs: a small Cloudflare Worker next to the Pages site (the site itself stays on Pages).
// Pages has no timers and cannot send email, so this Worker does both:
//   - send(): emails for the website and the dashboard, called over the Service binding JOBS (RPC)
//   - scheduled(): every 10 minutes unpaid-order reminders and price-feed retries; at 5 am the
//     nightly website rebuild (only when something changed) and, on Mondays, a backup email.
// It has no public address (workers_dev false). Deploy: npm run deploy:jobs
// Redeploy it when src/shared/ or functions/_lib/ change, so its rules stay the same as the site's.
import { WorkerEntrypoint } from 'cloudflare:workers';
import { runScheduled, sendMail } from '../../../functions/_lib/jobs.js';

export default class Jobs extends WorkerEntrypoint {
  async fetch() {
    return new Response('Not found', { status: 404 });
  }

  /** { to, subject, text } -> { ok, sent, message } */
  async send(message) {
    return sendMail(this.env, message || {});
  }

  async scheduled(controller) {
    this.ctx.waitUntil(
      runScheduled(this.env, controller.cron).then(
        (out) => console.log('jobs', controller.cron, JSON.stringify(out)),
        (err) => console.error('jobs failed', controller.cron, err),
      ),
    );
  }
}
