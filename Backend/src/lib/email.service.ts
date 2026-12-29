import { airportServiceLabel, multiDayTripLabel } from "./tripLabels";
// // Backend/src/lib/email.service.ts
// // Uses Brevo REST API (HTTPS port 443) instead of SMTP (port 587 - blocked on Render free tier)
// import axios from 'axios';

// const API_KEY = process.env.BREVO_API_KEY;
// const SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL;
// const SENDER_NAME = '22Logistics';

// async function sendEmail(to: string, subject: string, htmlContent: string) {
//   // Fire-and-forget - response is never blocked
//   axios
//     .post(
//       'https://api.brevo.com/v3/smtp/email',
//       {
//         sender: { name: SENDER_NAME, email: SENDER_EMAIL },
//         to: [{ email: to }],
//         subject,
//         htmlContent,
//       },
//       {
//         headers: {
//           'api-key': API_KEY,
//           'Content-Type': 'application/json',
//           Accept: 'application/json',
//         },
//         timeout: 15000,
//       }
//     )
//     .then(() => console.log(`✅ Email sent to ${to}`))
//     .catch((err) =>
//       console.error(`❌ Email failed for ${to}:`, err.response?.data ?? err.message)
//     );
// }

// export const sendVerificationEmail = async (email: string, code: string) => {
//   console.log(`\n📧 VERIFICATION CODE for ${email}: ${code}\n`);
//   sendEmail(
//     email,
//     'Your 22Logistics Verification Code',
//     `
//     <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
//       <h2 style="color:#0B1B2B">Verify your email</h2>
//       <p style="color:#374151">Use the code below to verify your account. It expires in <strong>15 minutes</strong>.</p>
//       <div style="font-size:36px;font-weight:800;letter-spacing:8px;color:#E4C77B;text-align:center;padding:24px 0">
//         ${code}
//       </div>
//       <p style="color:#9CA3AF;font-size:13px">If you didn't request this, you can safely ignore this email.</p>
//     </div>
//     `
//   );
// };

// export const sendPasswordResetEmail = async (email: string, code: string) => {
//   console.log(`\n📧 RESET CODE for ${email}: ${code}\n`);
//   sendEmail(
//     email,
//     'Reset your 22Logistics password',
//     `
//     <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
//       <h2 style="color:#0B1B2B">Password Reset</h2>
//       <p style="color:#374151">Use the code below to reset your password. It expires in <strong>15 minutes</strong>.</p>
//       <div style="font-size:36px;font-weight:800;letter-spacing:8px;color:#E4C77B;text-align:center;padding:24px 0">
//         ${code}
//       </div>
//       <p style="color:#9CA3AF;font-size:13px">If you didn't request this, ignore this email.</p>
//     </div>
//     `
//   );
// };

// Backend/src/lib/email.service.ts
// Uses Brevo REST API (HTTPS port 443) instead of SMTP (port 587 - blocked on Render free tier)
import axios from "axios";

const API_KEY = process.env.BREVO_API_KEY;
const SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL;
const SENDER_NAME = "22Logistics";
const LOGO_URL =
  process.env.LOGO_URL ??
  "https://res.cloudinary.com/df7l33e7p/image/upload/v1776926722/22LogisticsLogo_ojwyzz.png";

const emailHeader = () => `
  <div style="text-align:center;background:#f0f0f0;padding:24px;border-radius:12px;margin-bottom:24px">
    <img 
      src="${LOGO_URL}" 
      alt="22Logistics" 
      style="height:52px;object-fit:contain"
      onerror="this.style.display='none';document.getElementById('logo-fallback').style.display='block'"
    />
    <div id="logo-fallback" style="display:none">
      <span style="color:#E4C77B;font-size:22px;font-weight:800;letter-spacing:2px">22Logistics</span>
    </div>
  </div>
`;

export async function sendEmail(
  to: string,
  subject: string,
  htmlContent: string,
  textContent?: string,
) {
  // Fire-and-forget - response is never blocked
  axios
    .post(
      "https://api.brevo.com/v3/smtp/email",
      {
        sender: { name: SENDER_NAME, email: SENDER_EMAIL },
        to: [{ email: to }],
        subject,
        htmlContent,
        ...(textContent ? { textContent } : {}),
      },
      {
        headers: {
          "api-key": API_KEY,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        timeout: 15000,
      },
    )
    .then(() => console.log(`✅ Email sent to ${to}`))
    .catch((err) =>
      console.error(
        `❌ Email failed for ${to}:`,
        err.response?.data ?? err.message,
      ),
    );
}

/**
 * Email carrying a one-time code. Gmail's "Copy code" button and the phone
 * keyboard's suggestions find the code themselves, so it is kept easy to spot:
 * in the subject, in the first sentence, as unbroken digits on its own line,
 * and in a plain-text version. Keep other numbers out of these emails.
 */
const sendCodeEmail = (email: string, code: string, d: { title: string; label: string; purpose: string; minutes: number }) =>
  sendEmail(
    email,
    `${code} is your 22Logistics ${d.label}`,
    `
    <div style="display:none;max-height:0;overflow:hidden">Your 22Logistics ${d.label} is ${code}.</div>
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
    ${emailHeader()}
      <h2 style="color:#0B1B2B">${d.title}</h2>
      <p style="color:#374151">Your ${d.label} is:</p>
      <p style="font-size:36px;font-weight:800;color:#0B1B2B;background:#F9F6F0;border-radius:12px;text-align:center;padding:20px 0;margin:16px 0">${code}</p>
      <p style="color:#374151">Use it to ${d.purpose}. It expires in ${d.minutes} minutes.</p>
      <p style="color:#9CA3AF;font-size:13px">Never share this code. 22Logistics will not ask you for it. If you did not request it, you can ignore this email.</p>
    </div>
    `,
    `Your 22Logistics ${d.label} is:\n\n${code}\n\nUse it to ${d.purpose}. It expires in ${d.minutes} minutes.\n\nNever share this code. If you did not request it, you can ignore this email.`,
  );

export const sendVerificationEmail = async (email: string, code: string) =>
  sendCodeEmail(email, code, { title: "Verify your email", label: "verification code", purpose: "verify your account", minutes: 15 });

export const sendPasswordResetEmail = async (email: string, code: string) =>
  sendCodeEmail(email, code, { title: "Reset your password", label: "password reset code", purpose: "reset your password", minutes: 15 });

export const sendSecurityCodeEmail = async (email: string, code: string) =>
  sendCodeEmail(email, code, { title: "Confirm it is you", label: "verification code", purpose: "continue in the 22Logistics app", minutes: 10 });

export const sendWelcomeEmail = async (
  email: string,
  name: string,
  role: string,
) => {
  const isDriver = role === "DRIVER";
  const isBusiness = role === "BUSINESS";

  const roleMsg = isDriver
    ? "Complete your profile and upload your driver's license to start receiving ride requests."
    : isBusiness
      ? "Set up your business profile and start scheduling rides for your team."
      : "Schedule your first ride and experience seamless logistics.";

  sendEmail(
    email,
    `Welcome to 22Logistics, ${name}`,
    `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B;margin-bottom:8px">Welcome, ${name}</h2>
      <p style="color:#374151;line-height:1.6">
        Your account has been created successfully. ${roleMsg}
      </p>
      <div style="background:#F9F6F0;border-radius:12px;padding:20px;margin:24px 0;border-left:4px solid #E4C77B">
        <p style="color:#0B1B2B;font-weight:600;margin:0 0 4px">Need help getting started?</p>
        <p style="color:#6B7280;font-size:13px;margin:0">📞 +1238095832217 &nbsp;|&nbsp; ✉️ hello@22logistics.com</p>
      </div>
      <p style="color:#9CA3AF;font-size:12px;text-align:center;margin-top:24px">
        © 22Logistics - Moving you forward.
      </p>
    </div>
    `,
  );
};

export const sendDriverStatusEmail = async (
  email: string,
  customerName: string,
  status: "ARRIVED" | "IN_PROGRESS" | "COMPLETED",
  driverName: string,
  trackingId: string,
) => {
  const statusMap = {
    ARRIVED: {
      heading: "Driver Has Arrived",
      body: `${driverName} has arrived at your pick-up location. Please proceed to the vehicle.`,
    },
    IN_PROGRESS: {
      heading: "Your Ride Has Started",
      body: `${driverName} has started your trip. We wish you a safe journey.`,
    },
    COMPLETED: {
      heading: "Trip Completed",
      body: `Your trip with ${driverName} has been completed. Thank you for riding with 22Logistics.`,
    },
  };
  const { heading, body } = statusMap[status];

  sendEmail(
    email,
    `${heading} - Booking ${trackingId}`,
    `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B">${heading}</h2>
      <p style="color:#374151">Hi <strong>${customerName}</strong>, ${body}</p>
      <div style="background:#F9F6F0;border-radius:12px;padding:16px;margin:20px 0;border-left:4px solid #E4C77B">
        <p style="margin:0;color:#6B7280;font-size:13px">Booking ID: <strong style="color:#0B1B2B">${trackingId}</strong></p>
        <p style="margin:4px 0 0;color:#6B7280;font-size:13px">Driver: <strong style="color:#0B1B2B">${driverName}</strong></p>
      </div>
      <p style="color:#9CA3AF;font-size:12px;text-align:center;margin-top:24px">© 22Logistics - Moving you forward.</p>
    </div>
    `,
  );
};

//  Trip Completion Email ───────────────────────────────────
export const sendTripCompletionEmail = async (
  email: string,
  name: string,
  packageType: string,
  driverName: string,
  bookingId: string,
  totalAmount: number,
  appBaseUrl: string = process.env.APP_BASE_URL ?? "https://22logistics.com",
) => {
  // Deep link / web link that opens the rating flow
  const rateUrl = `${appBaseUrl}/rate?bookingId=${bookingId}`;

  sendEmail(
    email,
    "Your 22Logistics trip is complete",
    `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B">Trip Completed</h2>
      <p style="color:#374151">Hi <strong>${name}</strong>, thank you for riding with us.</p>
 
      <div style="background:#F9F6F0;border-radius:12px;padding:20px;margin:20px 0">
        <table style="width:100%;border-collapse:collapse">
          <tr>
            <td style="color:#6B7280;font-size:13px;padding:6px 0">Package</td>
            <td style="color:#0B1B2B;font-weight:600;font-size:13px;text-align:right">${packageType}</td>
          </tr>
          <tr>
            <td style="color:#6B7280;font-size:13px;padding:6px 0">Driver</td>
            <td style="color:#0B1B2B;font-weight:600;font-size:13px;text-align:right">${driverName}</td>
          </tr>
          <tr>
            <td style="color:#6B7280;font-size:13px;padding:6px 0">Amount Paid</td>
            <td style="color:#0B1B2B;font-weight:700;font-size:15px;text-align:right">₦${totalAmount.toLocaleString()}</td>
          </tr>
        </table>
      </div>
 
      <p style="color:#374151;font-size:14px;margin-bottom:12px">How was your experience? Rate your driver:</p>
      <div style="text-align:center;margin:16px 0 24px">
        ${[1, 2, 3, 4, 5]
          .map(
            (n) => `
          <a href="${rateUrl}&rating=${n}" style="display:inline-block;margin:0 4px;text-decoration:none;font-size:28px">⭐</a>
        `,
          )
          .join("")}
      </div>
      <div style="text-align:center">
        <a href="${rateUrl}" style="background:#E4C77B;color:#3E2723;padding:14px 32px;border-radius:10px;text-decoration:none;font-weight:700;font-size:14px;display:inline-block">
          Leave a Full Review
        </a>
      </div>
      <p style="color:#9CA3AF;font-size:12px;text-align:center;margin-top:28px">
        © 22Logistics - Moving you forward.
      </p>
    </div>
    `,
  );
};

// ── NEW: Support Request Email (sent to support team) ───────────
export const sendSupportRequestEmail = async (
  userEmail: string,
  userName: string,
  subject: string,
  description: string,
  screenshotUrl?: string,
) => {
  const supportInbox = process.env.SUPPORT_EMAIL ?? "hello@22logistics.com";

  // These can run in parallel
  await Promise.all([
    sendEmail(
      supportInbox,
      `[Support] ${subject} - from ${userName}`,
      `
      <div style="font-family:sans-serif;max-width:520px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
        <h2 style="color:#0B1B2B">New Support Request</h2>
        <table style="width:100%;border-collapse:collapse;margin-bottom:16px">
          <tr><td style="color:#6B7280;padding:6px 0;font-size:13px;width:100px">From</td><td style="color:#111;font-weight:600">${userName} &lt;${userEmail}&gt;</td></tr>
          <tr><td style="color:#6B7280;padding:6px 0;font-size:13px">Subject</td><td style="color:#111;font-weight:600">${subject}</td></tr>
        </table>
        <div style="background:#F9F6F0;border-radius:10px;padding:16px;color:#374151;font-size:14px;line-height:1.6;white-space:pre-wrap">${description}</div>
        ${screenshotUrl ? `<p style="margin-top:16px"><a href="${screenshotUrl}" style="color:#3B82F6">View Attached Screenshot</a></p>` : ""}
      </div>
      `,
    ),
    sendEmail(
      userEmail,
      "We received your message - 22Logistics Support",
      `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
        <h2 style="color:#0B1B2B">We have received your message, ${userName}</h2>
        <p style="color:#374151">Our team will review your request and get back to you within 24 hours.</p>
        <div style="background:#F9F6F0;border-radius:12px;padding:16px;margin:16px 0;border-left:4px solid #E4C77B">
          <p style="color:#6B7280;font-size:13px;margin:0"><strong>Subject:</strong> ${subject}</p>
        </div>
        <p style="color:#9CA3AF;font-size:12px">📞 +1238095832217 &nbsp;|&nbsp; ✉️ hello@22logistics.com</p>
      </div>
      `,
    ),
  ]);
};

export const sendTripDelayEmail = async (
  adminEmail: string,
  driverName: string,
  trackingId: string,
  delayMinutes: number,
  driverPhone: string,
  customerName: string,
) => {
  sendEmail(
    adminEmail,
    `Trip Delay Alert - ${trackingId}`,
    `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#EF4444">Trip Delay Alert</h2>
      <p style="color:#374151">A driver has not started their assigned trip on time.</p>
      <div style="background:#FEF2F2;border-radius:12px;padding:20px;margin:20px 0;border-left:4px solid #EF4444">
        <table style="width:100%;border-collapse:collapse">
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Booking ID</td><td style="color:#111;font-weight:600">${trackingId}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Driver</td><td style="color:#111;font-weight:600">${driverName}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Driver Phone</td><td style="color:#111;font-weight:600">${driverPhone}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Customer</td><td style="color:#111;font-weight:600">${customerName}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Delay</td><td style="color:#EF4444;font-weight:700">${delayMinutes} minutes late</td></tr>
        </table>
      </div>
      <p style="color:#374151;font-size:14px">Please contact the driver immediately to confirm their status.</p>
    </div>
    `,
  );
};

// ── Promo Grant Email ─────────────────────────────────────────
export const sendPromoEmail = async (
  email: string,
  name: string,
  code: string,
  description: string,
  discountValue: number,
  discountType: "PERCENTAGE" | "FIXED",
  expiresAt: Date,
) => {
  const discountLabel =
    discountType === "PERCENTAGE"
      ? `${discountValue}%`
      : `₦${discountValue.toLocaleString()}`;
  const expiry = expiresAt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  sendEmail(
    email,
    `You have earned ${discountLabel} off your next ride`,
    `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B">You have earned a reward, ${name}</h2>
      <p style="color:#374151">${description}</p>
      <div style="background:#FBF7EC;border:2px dashed #E4C77B;border-radius:12px;padding:24px;text-align:center;margin:24px 0">
        <p style="color:#6B7280;font-size:13px;margin:0 0 8px">Your promo code</p>
        <p style="font-size:28px;font-weight:800;letter-spacing:6px;color:#E4C77B;margin:0">${code}</p>
        <p style="color:#9CA3AF;font-size:12px;margin:8px 0 0">Expires ${expiry}</p>
      </div>
      <p style="color:#374151;font-size:14px">Apply this code at checkout to redeem your discount.</p>
      <p style="color:#9CA3AF;font-size:12px;text-align:center;margin-top:24px">© 22Logistics - Moving you forward.</p>
    </div>
    `,
  );
};

// ── Admin: New Booking Alert ──────────────────────────────────
const escapeHtml = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const sendAdminNewBookingEmail = async (
  adminEmail: string,
  customerName: string,
  trackingId: string,
  packageType: string,
  pickupAddress: string,
  dropoffAddress: string,
  scheduledAt: Date,
  totalAmount: number,
  rideType: string,
  details?: {
    airportService?: string | null;
    multiDayTripType?: string | null;
    duration?: string | null;
    addOns?: string[];
    fuelAddOnAmount?: number | null;
    promoCode?: string | null;
    discountAmount?: number | null;
    outsidePH?: boolean | null;
    notes?: string | null;
  },
) => {
  const d = details ?? {};
  const addOnsText = d.addOns?.length ? d.addOns.join(", ") : "";
  const airportText = airportServiceLabel(d.airportService);
  const multiDayText = multiDayTripLabel(d.multiDayTripType);
  // Values may contain customer-entered text (notes, addresses) - always escape.
  const extraRow = (label: string, value?: string | null) =>
    value
      ? `<tr><td style="color:#6B7280;font-size:13px;padding:6px 0">${label}</td><td style="color:#111;font-weight:600">${escapeHtml(value)}</td></tr>`
      : "";

  sendEmail(
    adminEmail,
    `New Booking - ${trackingId}`,
    `
    <div style="font-family:sans-serif;max-width:600px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B">New Booking Received</h2>
      <div style="background:#F9F6F0;border-radius:12px;padding:20px;margin:20px 0">
        <table style="width:100%;border-collapse:collapse">
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0;width:160px">Tracking ID</td><td style="color:#111;font-weight:600">${trackingId}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Customer</td><td style="color:#111;font-weight:600">${escapeHtml(customerName)}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Package</td><td style="color:#111;font-weight:600">${packageType}</td></tr>
          ${extraRow("Airport Service", airportText)}
          ${extraRow("Multi-Day Trip Type", multiDayText)}
          ${extraRow("Scheduled Duration", d.duration)}
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Date</td><td style="color:#111;font-weight:600">${new Date(scheduledAt).toLocaleString("en-NG")}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Pick-up</td><td style="color:#111;font-weight:600">${escapeHtml(pickupAddress)}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Drop-off</td><td style="color:#111;font-weight:600">${escapeHtml(dropoffAddress)}</td></tr>
          ${extraRow("Add-ons", addOnsText)}
          ${d.fuelAddOnAmount ? extraRow("Fueling Add-on", `₦${d.fuelAddOnAmount.toLocaleString()}`) : ""}
          ${d.promoCode ? `<tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Promo (${escapeHtml(d.promoCode)})</td><td style="color:#16a34a;font-weight:600">-₦${(d.discountAmount ?? 0).toLocaleString()}</td></tr>` : ""}
          ${d.outsidePH ? extraRow("Outside PH", "Yes") : ""}
          ${extraRow("Notes", d.notes)}
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Ride Type</td><td style="color:#111;font-weight:600">${rideType}</td></tr>
          <tr><td style="padding:14px 0;color:#111827;font-weight:800;font-size:16px">Total Amount</td><td style="padding:14px 0;font-weight:900;font-size:18px;text-align:right">₦${totalAmount.toLocaleString()}</td></tr>
        </table>
      </div>
      <p style="color:#9CA3AF;font-size:12px;text-align:center">© 22Logistics Admin Alerts</p>
    </div>
    `,
  );
};


// ── Admin: Booking Status Update Alert ───────────────────────
export const sendAdminBookingStatusEmail = async (
  adminEmail: string,
  trackingId: string,
  customerName: string,
  newStatus: string,
  driverName?: string,
) => {
  const statusColors: Record<string, string> = {
    ACCEPTED: "#10B981",
    IN_PROGRESS: "#3B82F6",
    COMPLETED: "#6366F1",
    CANCELLED: "#EF4444",
  };
  const color = statusColors[newStatus] ?? "#6B7280";

  sendEmail(
    adminEmail,
    `Booking ${trackingId} - Status: ${newStatus}`,
    `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B">Booking Status Update</h2>
      <div style="background:#F9F6F0;border-radius:12px;padding:20px;margin:20px 0;border-left:4px solid ${color}">
        <table style="width:100%;border-collapse:collapse">
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0;width:120px">Tracking ID</td><td style="color:#111;font-weight:600">${trackingId}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Customer</td><td style="color:#111;font-weight:600">${customerName}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">New Status</td><td style="font-weight:700;color:${color}">${newStatus}</td></tr>
          ${driverName ? `<tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Driver</td><td style="color:#111;font-weight:600">${driverName}</td></tr>` : ""}
        </table>
      </div>
      <p style="color:#9CA3AF;font-size:12px;text-align:center">© 22Logistics Admin Alerts</p>
    </div>
    `,
  );
};

export const sendExtensionEmail = async (
  email: string,
  name: string,
  role: "customer" | "driver" | "admin",
  customerName: string,
  trackingId: string,
  hours: number,
  amount: number,
  driverName?: string,
) => {
  const isDriver = role === "driver";
  const isAdmin = role === "admin";

  const subject = isAdmin
    ? `Trip Extension Payment - ${trackingId}`
    : isDriver
      ? `Trip Extended - ${trackingId}`
      : `Your trip has been extended - ${trackingId}`;

  const heading = isAdmin
    ? "Trip Extension Received"
    : isDriver
      ? "Trip Extended by Customer"
      : "Trip Extension Confirmed";

  const intro = isAdmin
    ? `A customer has paid for a trip extension.`
    : isDriver
      ? `<strong>${customerName}</strong> has extended their trip. Please continue service for the additional time.`
      : `Hi <strong>${name}</strong>, your trip extension has been confirmed.`;

  sendEmail(
    email,
    subject,
    `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B">${heading}</h2>
      <p style="color:#374151">${intro}</p>
      <div style="background:#F9F6F0;border-radius:12px;padding:20px;margin:20px 0;border-left:4px solid #E4C77B">
        <table style="width:100%;border-collapse:collapse">
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0;width:140px">Booking ID</td><td style="color:#111;font-weight:600">${trackingId}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Customer</td><td style="color:#111;font-weight:600">${customerName}</td></tr>
          ${driverName ? `<tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Driver</td><td style="color:#111;font-weight:600">${driverName}</td></tr>` : ""}
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Extension</td><td style="color:#111;font-weight:600">+${hours} hour${hours > 1 ? "s" : ""}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Amount Paid</td><td style="color:#0B1B2B;font-weight:700;font-size:15px">₦${amount.toLocaleString()}</td></tr>
        </table>
      </div>
      <p style="color:#9CA3AF;font-size:12px;text-align:center;margin-top:24px">© 22Logistics - Moving you forward.</p>
    </div>
    `,
  );
};

// Store links for staff invites.
const PLAY_STORE_URL =
  process.env.PLAY_STORE_URL ??
  "https://play.google.com/store/apps/details?id=com.vendoramarketplace.logistics";
const APP_STORE_URL = process.env.APP_STORE_URL ?? "https://apps.apple.com/app/22logistics/id6849325346";

/** Black two-line store badge (email-safe: no SVG, styled like the official badges). */
const storeBadge = (href: string, small: string, big: string) => `
  <a href="${escapeHtml(href)}" target="_blank" rel="noopener" style="display:inline-block;margin:6px;padding:7px 16px 8px;background:#000;border:1px solid #A6A6A6;border-radius:9px;color:#fff;text-decoration:none;text-align:left;min-width:132px;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif">
    <span style="display:block;font-size:10px;line-height:12px;letter-spacing:.3px">${small}</span>
    <span style="display:block;font-size:18px;line-height:22px;font-weight:600">${big}</span>
  </a>`;

const MEMBER_ROLE_TEXT: Record<string, string> = {
  ADMIN: "Company Administrator (manage staff, view all company schedules, reports and invoices)",
  MANAGER: "Manager (schedule rides and view your department's schedules and reports)",
  STAFF: "Staff (schedule rides for company business)",
};

export const sendBusinessInviteEmail = async (
  email: string,
  d: {
    name: string;
    companyName: string;
    inviterName: string;
    role: string;
    department?: string | null;
    code: string;
    expiresAt: Date;
  },
) => {
  sendEmail(
    email,
    `${d.companyName} invited you to 22Logistics`,
    `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B;margin-bottom:8px">Hi ${escapeHtml(d.name)},</h2>
      <p style="color:#374151;line-height:1.6">
        <strong>${escapeHtml(d.inviterName)}</strong> has invited you to schedule rides on behalf of
        <strong>${escapeHtml(d.companyName)}</strong> on 22Logistics.
      </p>
      <p style="color:#374151;line-height:1.6;margin:0">
        Role: <strong>${escapeHtml(MEMBER_ROLE_TEXT[d.role] ?? d.role)}</strong>
        ${d.department ? `<br/>Department: <strong>${escapeHtml(d.department)}</strong>` : ""}
      </p>
      <div style="background:#F9F6F0;border-radius:12px;padding:20px;margin:24px 0;border-left:4px solid #E4C77B">
        <p style="color:#0B1B2B;font-weight:600;margin:0 0 8px">How to join</p>
        <ol style="color:#374151;font-size:14px;line-height:1.7;margin:0;padding-left:18px">
          <li>Download the 22Logistics app.</li>
          <li>Sign up or log in with <strong>${escapeHtml(email)}</strong> (this email address).</li>
          <li>Go to <strong>Account → Join a Company</strong> and enter your invitation code.</li>
        </ol>
        <p style="color:#6B7280;font-size:13px;margin:10px 0 0">
          Already have a 22Logistics account with this email? Your invitation is available in the app under
          <strong>Account → Join a Company</strong>. Tap Accept; no code is required.
        </p>
      </div>
      <div style="text-align:center">
        ${storeBadge(APP_STORE_URL, "Download on the", "App Store")}
        ${storeBadge(PLAY_STORE_URL, "GET IT ON", "Google Play")}
      </div>
      <p style="color:#374151;text-align:center;margin:24px 0 4px">Your invitation code</p>
      <div style="font-size:32px;font-weight:800;letter-spacing:6px;color:#E4C77B;text-align:center;padding:8px 0 16px">
        ${escapeHtml(d.code)}
      </div>
      <p style="color:#9CA3AF;font-size:13px;text-align:center">
        The code works only with this email address and expires on
        ${d.expiresAt.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}.
        If you weren't expecting this, you can ignore this email.
      </p>
    </div>
    `,
  );
};

const ADMIN_ROLE_TEXT: Record<string, string> = {
  SUPER_ADMIN: "Super Admin (everything, including managing other admins)",
  OPERATIONS: "Operations (bookings, drivers, live trips, users and support)",
  FINANCE: "Finance (payments, refunds, promotions and bookings)",
  SUPPORT: "Support (support tickets, bookings, live trips and users)",
  CUSTOM: "Custom (the areas chosen for you)",
};

/** Invitation to the admin dashboard. The link fills in the code when ADMIN_DASHBOARD_URL is set. */
export const sendAdminInviteEmail = async (
  email: string,
  d: { name: string; inviterName: string; adminRole: string; code: string; expiresAt: Date; require2fa: boolean },
) => {
  const base = (process.env.ADMIN_DASHBOARD_URL ?? "").replace(/\/+$/, "");
  const link = base ? `${base}/login?invite=${encodeURIComponent(d.code)}&email=${encodeURIComponent(email)}` : "";
  const expires = d.expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  sendEmail(
    email,
    `You're invited to the 22Logistics admin dashboard`,
    `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B;margin-bottom:8px">Hi ${escapeHtml(d.name)},</h2>
      <p style="color:#374151;line-height:1.6">
        <strong>${escapeHtml(d.inviterName)}</strong> has invited you to help run 22Logistics from the admin dashboard.
      </p>
      <p style="color:#374151;line-height:1.6;margin:0">Role: <strong>${escapeHtml(ADMIN_ROLE_TEXT[d.adminRole] ?? d.adminRole)}</strong></p>
      <div style="background:#F9F6F0;border-radius:12px;padding:20px;margin:24px 0;border-left:4px solid #E4C77B">
        <p style="color:#0B1B2B;font-weight:600;margin:0 0 8px">Your invitation code</p>
        <p style="font-size:28px;font-weight:800;letter-spacing:4px;color:#0B1B2B;margin:0">${escapeHtml(d.code)}</p>
        <ol style="color:#374151;font-size:14px;line-height:1.7;margin:12px 0 0;padding-left:18px">
          <li>Open the admin dashboard${link ? "" : " sign-in page"} and choose <strong>I have an invitation</strong>.</li>
          <li>Enter <strong>${escapeHtml(email)}</strong> and the code above, then choose a password.</li>
          ${d.require2fa ? "<li>Set up two-step verification. Have Google Authenticator (or a similar app) ready on your phone.</li>" : ""}
        </ol>
        <p style="color:#6B7280;font-size:13px;margin:10px 0 0">The code works once and expires on ${expires}.</p>
      </div>
      ${link ? `<div style="text-align:center"><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#0B1B2B;color:#E4C77B;text-decoration:none;border-radius:10px;font-weight:700">Accept invitation</a></div>` : ""}
      <p style="color:#9CA3AF;font-size:13px;margin-top:24px">If you weren't expecting this, you can ignore this email.</p>
    </div>
    `,
    `${d.inviterName} invited you to the 22Logistics admin dashboard as ${ADMIN_ROLE_TEXT[d.adminRole] ?? d.adminRole}.\n\nInvitation code: ${d.code}\n${link ? `\nAccept: ${link}\n` : ""}\nChoose "I have an invitation" on the sign-in page, enter this email and the code, then choose a password.${d.require2fa ? " You'll then set up two-step verification." : ""}\n\nThe code expires on ${expires}.`,
  );
};

const simpleEmail = (title: string, body: string) => `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B;margin-bottom:8px">${title}</h2>
      ${body}
    </div>`;

/** A car freed up for a request the customer saved when none was free. */
export const sendFleetAvailableEmail = async (email: string, name: string, summary: string) =>
  sendEmail(
    email,
    "A car is now available for your trip",
    simpleEmail(
      `Good news, ${escapeHtml(name.split(" ")[0] || "there")}`,
      `<p style="color:#374151;line-height:1.6">A car is now free for the trip you saved: <strong>${escapeHtml(summary)}</strong>.</p>
       <p style="color:#374151;line-height:1.6">Open the 22Logistics app and tap <strong>Book now</strong> on your saved request under Schedule. Cars go to whoever books first, so book soon to keep it.</p>`,
    ),
    `A car is now free for the trip you saved: ${summary}.\n\nOpen the 22Logistics app and tap "Book now" on your saved request under Schedule. Cars go to whoever books first.`,
  );

/** Saved request ran out of time without a car freeing up. */
export const sendFleetWaitlistExpiredEmail = async (email: string, name: string, summary: string) =>
  sendEmail(
    email,
    "No car became available for your saved trip",
    simpleEmail(
      `Sorry, ${escapeHtml(name.split(" ")[0] || "there")}`,
      `<p style="color:#374151;line-height:1.6">No car became free in time for <strong>${escapeHtml(summary)}</strong>, so we've closed that saved request. Nothing was charged.</p>
       <p style="color:#374151;line-height:1.6">You can schedule another time in the app.</p>`,
    ),
  );

export const sendAdminFleetLowEmail = async (email: string, freeNow: number, active: number, threshold: number) =>
  sendEmail(
    email,
    `Fleet alert: only ${freeNow} car${freeNow === 1 ? "" : "s"} free`,
    simpleEmail(
      "Fleet running low",
      `<p style="color:#374151;line-height:1.6">Only <strong>${freeNow}</strong> of ${active} active car${active === 1 ? "" : "s"} are free right now (alert level: fewer than ${threshold}). New bookings may be refused until cars come back.</p>
       <p style="color:#374151;line-height:1.6">Check the Fleet page in the admin dashboard: cars in maintenance, cars without drivers, and trips running late.</p>`,
    ),
  );

/** A tracked flight changed in a way the customer or an admin must know about. */
export const sendFlightAlertEmail = async (email: string, subject: string, heading: string, lines: string[]) =>
  sendEmail(
    email,
    subject,
    simpleEmail(
      escapeHtml(heading),
      lines.map((l) => `<p style="color:#374151;line-height:1.6">${escapeHtml(l)}</p>`).join(""),
    ),
    lines.join("\n\n"),
  );
