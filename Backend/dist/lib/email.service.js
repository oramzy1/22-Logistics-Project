"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a, _b, _c;
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendBusinessInviteEmail = exports.sendExtensionEmail = exports.sendAdminBookingStatusEmail = exports.sendAdminNewBookingEmail = exports.sendPromoEmail = exports.sendTripDelayEmail = exports.sendSupportRequestEmail = exports.sendTripCompletionEmail = exports.sendDriverStatusEmail = exports.sendWelcomeEmail = exports.sendPasswordResetEmail = exports.sendVerificationEmail = void 0;
exports.sendEmail = sendEmail;
const tripLabels_1 = require("./tripLabels");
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
const axios_1 = __importDefault(require("axios"));
const API_KEY = process.env.BREVO_API_KEY;
const SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL;
const SENDER_NAME = "22Logistics";
const LOGO_URL = (_a = process.env.LOGO_URL) !== null && _a !== void 0 ? _a : "https://res.cloudinary.com/df7l33e7p/image/upload/v1776926722/22LogisticsLogo_ojwyzz.png";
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
function sendEmail(to, subject, htmlContent) {
    return __awaiter(this, void 0, void 0, function* () {
        // Fire-and-forget - response is never blocked
        axios_1.default
            .post("https://api.brevo.com/v3/smtp/email", {
            sender: { name: SENDER_NAME, email: SENDER_EMAIL },
            to: [{ email: to }],
            subject,
            htmlContent,
        }, {
            headers: {
                "api-key": API_KEY,
                "Content-Type": "application/json",
                Accept: "application/json",
            },
            timeout: 15000,
        })
            .then(() => console.log(`✅ Email sent to ${to}`))
            .catch((err) => {
            var _a, _b;
            return console.error(`❌ Email failed for ${to}:`, (_b = (_a = err.response) === null || _a === void 0 ? void 0 : _a.data) !== null && _b !== void 0 ? _b : err.message);
        });
    });
}
const sendVerificationEmail = (email, code) => __awaiter(void 0, void 0, void 0, function* () {
    sendEmail(email, "Your 22Logistics Verification Code", `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
    ${emailHeader()}
      <h2 style="color:#0B1B2B">Verify your email</h2>
      <p style="color:#374151">Use the code below to verify your account. It expires in <strong>15 minutes</strong>.</p>
      <div style="font-size:36px;font-weight:800;letter-spacing:8px;color:#E4C77B;text-align:center;padding:24px 0">
        ${code}
      </div>
      <p style="color:#9CA3AF;font-size:13px">If you didn't request this, you can safely ignore this email.</p>
    </div>
    `);
});
exports.sendVerificationEmail = sendVerificationEmail;
const sendPasswordResetEmail = (email, code) => __awaiter(void 0, void 0, void 0, function* () {
    sendEmail(email, "Reset your 22Logistics password", `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
    ${emailHeader()}
      <h2 style="color:#0B1B2B">Password Reset</h2>
      <p style="color:#374151">Use the code below to reset your password. It expires in <strong>15 minutes</strong>.</p>
      <div style="font-size:36px;font-weight:800;letter-spacing:8px;color:#E4C77B;text-align:center;padding:24px 0">
        ${code}
      </div>
      <p style="color:#9CA3AF;font-size:13px">If you didn't request this, ignore this email.</p>
    </div>
    `);
});
exports.sendPasswordResetEmail = sendPasswordResetEmail;
const sendWelcomeEmail = (email, name, role) => __awaiter(void 0, void 0, void 0, function* () {
    const isDriver = role === "DRIVER";
    const isBusiness = role === "BUSINESS";
    const roleMsg = isDriver
        ? "Complete your profile and upload your driver's license to start receiving ride requests."
        : isBusiness
            ? "Set up your business profile and start scheduling rides for your team."
            : "Schedule your first ride and experience seamless logistics.";
    sendEmail(email, `Welcome to 22Logistics, ${name}!`, `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B;margin-bottom:8px">Welcome aboard, ${name}! 🎉</h2>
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
    `);
});
exports.sendWelcomeEmail = sendWelcomeEmail;
const sendDriverStatusEmail = (email, customerName, status, driverName, trackingId) => __awaiter(void 0, void 0, void 0, function* () {
    const statusMap = {
        ARRIVED: {
            emoji: "📍",
            heading: "Driver Has Arrived",
            body: `${driverName} has arrived at your pickup location. Please head out now.`,
        },
        IN_PROGRESS: {
            emoji: "🚗",
            heading: "Your Ride Has Started",
            body: `${driverName} has started your trip. Sit back and enjoy the ride!`,
        },
        COMPLETED: {
            emoji: "✅",
            heading: "Trip Completed",
            body: `Your trip with ${driverName} has been completed. Thank you for riding with 22Logistics!`,
        },
    };
    const { emoji, heading, body } = statusMap[status];
    sendEmail(email, `${emoji} ${heading} - Booking ${trackingId}`, `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B">${emoji} ${heading}</h2>
      <p style="color:#374151">Hi <strong>${customerName}</strong>, ${body}</p>
      <div style="background:#F9F6F0;border-radius:12px;padding:16px;margin:20px 0;border-left:4px solid #E4C77B">
        <p style="margin:0;color:#6B7280;font-size:13px">Booking ID: <strong style="color:#0B1B2B">${trackingId}</strong></p>
        <p style="margin:4px 0 0;color:#6B7280;font-size:13px">Driver: <strong style="color:#0B1B2B">${driverName}</strong></p>
      </div>
      <p style="color:#9CA3AF;font-size:12px;text-align:center;margin-top:24px">© 22Logistics - Moving you forward.</p>
    </div>
    `);
});
exports.sendDriverStatusEmail = sendDriverStatusEmail;
//  Trip Completion Email ───────────────────────────────────
const sendTripCompletionEmail = (email, name, packageType, driverName, bookingId, totalAmount, appBaseUrl) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    if (appBaseUrl === void 0) { appBaseUrl = (_a = process.env.APP_BASE_URL) !== null && _a !== void 0 ? _a : "https://22logistics.com"; }
    // Deep link / web link that opens the rating flow
    const rateUrl = `${appBaseUrl}/rate?bookingId=${bookingId}`;
    sendEmail(email, "Your 22Logistics trip is complete!", `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B">Trip Completed ✅</h2>
      <p style="color:#374151">Hi <strong>${name}</strong>, thank you for riding with us!</p>
 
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
        .map((n) => `
          <a href="${rateUrl}&rating=${n}" style="display:inline-block;margin:0 4px;text-decoration:none;font-size:28px">⭐</a>
        `)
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
    `);
});
exports.sendTripCompletionEmail = sendTripCompletionEmail;
// ── NEW: Support Request Email (sent to support team) ───────────
const sendSupportRequestEmail = (userEmail, userName, subject, description, screenshotUrl) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const supportInbox = (_a = process.env.SUPPORT_EMAIL) !== null && _a !== void 0 ? _a : "hello@22logistics.com";
    // These can run in parallel
    yield Promise.all([
        sendEmail(supportInbox, `[Support] ${subject} - from ${userName}`, `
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
      `),
        sendEmail(userEmail, "We received your message - 22Logistics Support", `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
        <h2 style="color:#0B1B2B">We got your message, ${userName}!</h2>
        <p style="color:#374151">Our team will review your request and get back to you within 24 hours.</p>
        <div style="background:#F9F6F0;border-radius:12px;padding:16px;margin:16px 0;border-left:4px solid #E4C77B">
          <p style="color:#6B7280;font-size:13px;margin:0"><strong>Subject:</strong> ${subject}</p>
        </div>
        <p style="color:#9CA3AF;font-size:12px">📞 +1238095832217 &nbsp;|&nbsp; ✉️ hello@22logistics.com</p>
      </div>
      `),
    ]);
});
exports.sendSupportRequestEmail = sendSupportRequestEmail;
const sendTripDelayEmail = (adminEmail, driverName, trackingId, delayMinutes, driverPhone, customerName) => __awaiter(void 0, void 0, void 0, function* () {
    sendEmail(adminEmail, `⚠️ Trip Delay Alert - ${trackingId}`, `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#EF4444">Trip Delay Alert ⚠️</h2>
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
    `);
});
exports.sendTripDelayEmail = sendTripDelayEmail;
// ── Promo Grant Email ─────────────────────────────────────────
const sendPromoEmail = (email, name, code, description, discountValue, discountType, expiresAt) => __awaiter(void 0, void 0, void 0, function* () {
    const discountLabel = discountType === "PERCENTAGE"
        ? `${discountValue}%`
        : `₦${discountValue.toLocaleString()}`;
    const expiry = expiresAt.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
    });
    sendEmail(email, `🎉 You've earned a promo - ${discountLabel} off your next ride!`, `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B">You've earned a reward, ${name}! 🎉</h2>
      <p style="color:#374151">${description}</p>
      <div style="background:#FBF7EC;border:2px dashed #E4C77B;border-radius:12px;padding:24px;text-align:center;margin:24px 0">
        <p style="color:#6B7280;font-size:13px;margin:0 0 8px">Your promo code</p>
        <p style="font-size:28px;font-weight:800;letter-spacing:6px;color:#E4C77B;margin:0">${code}</p>
        <p style="color:#9CA3AF;font-size:12px;margin:8px 0 0">Expires ${expiry}</p>
      </div>
      <p style="color:#374151;font-size:14px">Apply this code at checkout to redeem your discount.</p>
      <p style="color:#9CA3AF;font-size:12px;text-align:center;margin-top:24px">© 22Logistics - Moving you forward.</p>
    </div>
    `);
});
exports.sendPromoEmail = sendPromoEmail;
// ── Admin: New Booking Alert ──────────────────────────────────
const escapeHtml = (v) => String(v !== null && v !== void 0 ? v : "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const sendAdminNewBookingEmail = (adminEmail, customerName, trackingId, packageType, pickupAddress, dropoffAddress, scheduledAt, totalAmount, rideType, details) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const d = details !== null && details !== void 0 ? details : {};
    const addOnsText = ((_a = d.addOns) === null || _a === void 0 ? void 0 : _a.length) ? d.addOns.join(", ") : "";
    const airportText = (0, tripLabels_1.airportServiceLabel)(d.airportService);
    const multiDayText = (0, tripLabels_1.multiDayTripLabel)(d.multiDayTripType);
    // Values may contain customer-entered text (notes, addresses) - always escape.
    const extraRow = (label, value) => value
        ? `<tr><td style="color:#6B7280;font-size:13px;padding:6px 0">${label}</td><td style="color:#111;font-weight:600">${escapeHtml(value)}</td></tr>`
        : "";
    sendEmail(adminEmail, `📦 New Booking - ${trackingId}`, `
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
          ${extraRow("Duration", d.duration)}
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Date</td><td style="color:#111;font-weight:600">${new Date(scheduledAt).toLocaleString("en-NG")}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Pick-up</td><td style="color:#111;font-weight:600">${escapeHtml(pickupAddress)}</td></tr>
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Drop-off</td><td style="color:#111;font-weight:600">${escapeHtml(dropoffAddress)}</td></tr>
          ${extraRow("Add-ons", addOnsText)}
          ${d.fuelAddOnAmount ? extraRow("Fueling Add-on", `₦${d.fuelAddOnAmount.toLocaleString()}`) : ""}
          ${d.promoCode ? `<tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Promo (${escapeHtml(d.promoCode)})</td><td style="color:#16a34a;font-weight:600">-₦${((_b = d.discountAmount) !== null && _b !== void 0 ? _b : 0).toLocaleString()}</td></tr>` : ""}
          ${d.outsidePH ? extraRow("Outside PH", "Yes") : ""}
          ${extraRow("Notes", d.notes)}
          <tr><td style="color:#6B7280;font-size:13px;padding:6px 0">Ride Type</td><td style="color:#111;font-weight:600">${rideType}</td></tr>
          <tr><td style="padding:14px 0;color:#111827;font-weight:800;font-size:16px">Total Amount</td><td style="padding:14px 0;font-weight:900;font-size:18px;text-align:right">₦${totalAmount.toLocaleString()}</td></tr>
        </table>
      </div>
      <p style="color:#9CA3AF;font-size:12px;text-align:center">© 22Logistics Admin Alerts</p>
    </div>
    `);
});
exports.sendAdminNewBookingEmail = sendAdminNewBookingEmail;
// ── Admin: Booking Status Update Alert ───────────────────────
const sendAdminBookingStatusEmail = (adminEmail, trackingId, customerName, newStatus, driverName) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const statusColors = {
        ACCEPTED: "#10B981",
        IN_PROGRESS: "#3B82F6",
        COMPLETED: "#6366F1",
        CANCELLED: "#EF4444",
    };
    const color = (_a = statusColors[newStatus]) !== null && _a !== void 0 ? _a : "#6B7280";
    sendEmail(adminEmail, `🔔 Booking ${trackingId} - Status: ${newStatus}`, `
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
    `);
});
exports.sendAdminBookingStatusEmail = sendAdminBookingStatusEmail;
const sendExtensionEmail = (email, name, role, customerName, trackingId, hours, amount, driverName) => __awaiter(void 0, void 0, void 0, function* () {
    const isDriver = role === "driver";
    const isAdmin = role === "admin";
    const subject = isAdmin
        ? `🔄 Trip Extension Payment - ${trackingId}`
        : isDriver
            ? `Trip Extended - ${trackingId}`
            : `Your trip has been extended - ${trackingId}`;
    const heading = isAdmin
        ? "Trip Extension Received"
        : isDriver
            ? "Trip Extended by Customer"
            : "Trip Extension Confirmed ✅";
    const intro = isAdmin
        ? `A customer has paid for a trip extension.`
        : isDriver
            ? `<strong>${customerName}</strong> has extended their trip. Please continue service for the additional time.`
            : `Hi <strong>${name}</strong>, your trip extension has been confirmed.`;
    sendEmail(email, subject, `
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
    `);
});
exports.sendExtensionEmail = sendExtensionEmail;
// Store links for staff invites. Set APP_STORE_URL once the iOS app is live.
const PLAY_STORE_URL = (_b = process.env.PLAY_STORE_URL) !== null && _b !== void 0 ? _b : "https://play.google.com/store/apps/details?id=com.vendoramarketplace.logistics";
const APP_STORE_URL = (_c = process.env.APP_STORE_URL) !== null && _c !== void 0 ? _c : "";
const MEMBER_ROLE_TEXT = {
    ADMIN: "Company Administrator (manage staff, view all company schedules, reports and invoices)",
    MANAGER: "Manager (schedule rides and view your department's schedules and reports)",
    STAFF: "Staff (schedule rides for company business)",
};
const sendBusinessInviteEmail = (email, d) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const btn = (href, label) => `<a href="${escapeHtml(href)}" style="display:inline-block;margin:6px;padding:12px 20px;background:#0B1B2B;color:#E4C77B;text-decoration:none;border-radius:10px;font-weight:700">${label}</a>`;
    sendEmail(email, `${d.companyName} invited you to 22Logistics`, `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
      ${emailHeader()}
      <h2 style="color:#0B1B2B;margin-bottom:8px">Hi ${escapeHtml(d.name)},</h2>
      <p style="color:#374151;line-height:1.6">
        <strong>${escapeHtml(d.inviterName)}</strong> has invited you to schedule rides on behalf of
        <strong>${escapeHtml(d.companyName)}</strong> on 22Logistics.
      </p>
      <p style="color:#374151;line-height:1.6;margin:0">
        Role: <strong>${escapeHtml((_a = MEMBER_ROLE_TEXT[d.role]) !== null && _a !== void 0 ? _a : d.role)}</strong>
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
          Already use 22Logistics with this email? The invitation is waiting in the app under
          <strong>Account → Join a Company</strong>; tap Accept, no code needed.
        </p>
      </div>
      <div style="text-align:center">
        ${btn(PLAY_STORE_URL, "Get it on Google Play")}
        ${APP_STORE_URL ? btn(APP_STORE_URL, "Download on the App Store") : ""}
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
    `);
});
exports.sendBusinessInviteEmail = sendBusinessInviteEmail;
