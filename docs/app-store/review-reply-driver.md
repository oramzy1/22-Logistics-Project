# Reply to App Review: 22 Logistics Driver (Guideline 2.1)

Paste the text between the lines into the reply in App Store Connect, attach the screen recording, and paste the same text into App Review Information > Notes. Fill in the [square brackets] first. Do not commit real passwords to this file.

---

Hello, and thank you for the review. Our answers are below, in the order you asked.

1. SCREEN RECORDING
Attached, recorded on an iPhone running the latest version of iOS. It starts by launching the app and shows: registering a new driver account and uploading a driver's licence; signing in with the demo account; going online; receiving and accepting a ride request; arriving, starting and finishing the trip; messaging and calling the passenger; the trip history; and deleting an account (Account > Danger Zone > Delete Account).

2. PURPOSE AND AUDIENCE
22 Logistics is a car-with-driver booking service in Nigeria. Customers use our separate app, "22 Logistics", to book a car and a professional driver ahead of time: for a few hours, a full day, several days, or an airport trip.

This app, 22 Logistics Driver, is for the drivers who carry out those bookings. Any licensed driver can download it and register; our team checks the driver's licence before the account can receive rides. Drivers use the app to go online, review ride requests (pickup, drop-off, date and length), accept or decline them, and manage each trip from pickup to drop-off.

The problem it solves: customers get a reliable, pre-scheduled driver, and drivers get a steady list of scheduled work with all trip details in one place, instead of arranging trips by phone.

3. HOW TO USE THE APP
Demo driver account (already approved, two-step verification off):
- Email: [driver demo email]
- Password: [password]

Steps:
1. Sign in with the account above.
2. On Home, the availability switch is on, so the driver is online.
3. Ride requests appear under "Ride Request". Tap "Accept Ride" to accept one.
4. Open the Active Trip tab: mark Arrived, Start Trip and End Trip. The chat and call buttons contact the passenger.
5. The History tab lists past trips. The Account tab holds the profile, vehicle details, security settings, support and account deletion.

To make a new ride request arrive, sign in to the customer app "22 Logistics" with [customer demo email] / [password] and book a 3-hour trip in Port Harcourt. The request reaches the demo driver within a few seconds.

4. EXTERNAL SERVICES
- Our own server (hosted on Render) with a PostgreSQL database (Supabase): accounts, bookings and trips
- Socket.IO: live trip updates and chat between driver and passenger
- Expo push notifications and Apple Push Notification service: ride alerts
- Brevo: sign-in and verification emails
- Cloudinary: storing profile photos and driver's licence images
- Metered: relay servers that connect voice calls between driver and passenger (WebRTC)
- Sign in with Apple and Google Sign-In: optional sign-in
- Paystack: customers pay for trips in the customer app. Drivers make no payments in this app.

5. REGIONAL DIFFERENCES
The service runs in Nigeria, starting with Rivers State (Port Harcourt), including trips to other states. The app works the same everywhere, but ride requests only exist where we operate. There is no region-specific content.

6. REGULATED ACTIVITY
The app is operated by Global Nexus Solutions LTD, registered in Nigeria [CAC registration number]. Every driver must upload a valid Nigerian driver's licence, which our team checks before the account can accept rides. [Attach the CAC certificate and any transport operating permit, if you have one.]

7. IN-APP PURCHASE
None. The driver app sells nothing. Customers pay for real-world transport in the customer app through Paystack, which is a physical service used outside the app (Guideline 3.1.3(e)).

Thank you,
[Name]
Global Nexus Solutions LTD
[Phone], [Email]

---
