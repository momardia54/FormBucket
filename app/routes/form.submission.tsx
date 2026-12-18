// Resource route behind the submission sheet: one submission with its neighbours and webhook deliveries.
import type { Route } from "./+types/form.submission"
import { failed, formInput, ok, requireForm } from "~/server/dashboard.server"
import { deleteSubmissions, getSubmission, neighbours } from "~/server/submissions.server"
import { emailsForSubmission, resendEmail } from "~/server/email.server"
import { deliveriesForSubmission, resendDelivery } from "~/server/webhook.server"

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const submission = await getSubmission(env, form.id, params.submissionId)
  // Not a 404: this loader re-runs after the submission is deleted, and throwing would replace the page with the error screen.
  if (!submission) return { submission: null, deliveries: [], emails: [], newer: null, older: null }
  const [deliveries, emails, around] = await Promise.all([deliveriesForSubmission(env, form.id, submission.id), emailsForSubmission(env, form.id, submission.id), neighbours(env, form.id, submission.seq)])
  return { submission, deliveries, emails, ...around }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const input = await formInput(request)

  if (input.intent === "delete") {
    const n = await deleteSubmissions(env, form.id, [params.submissionId])
    return n > 0 ? ok("Submission deleted") : failed("This submission no longer exists.", 404)
  }
  if (input.intent === "resend") {
    const done = await resendDelivery(env, form.id, input.delivery ?? "")
    return done ? ok("Webhook sent again") : failed("That delivery no longer exists.", 404)
  }
  if (input.intent === "resend_email") {
    const done = await resendEmail(env, form.id, input.delivery ?? "")
    return done ? ok("Email sent again") : failed("That email no longer exists.", 404)
  }
  return failed("Unknown action")
}
