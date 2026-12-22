# App Store listing

Copy each block into the matching box in App Store Connect. Anything in [square brackets] must be filled in first.

# Customer app (22 Logistics)

## App information

Name (30 characters at most):

```name
22 Logistics
```

Subtitle (30 at most):

```subtitle
Cars with drivers, on schedule
```

- Primary category: Travel
- Secondary category: Business
- Bundle ID: `com.vendoramarketplace.logistics`
- Privacy Policy URL: `https://22-logistics.com/privacy`

## Product page

Promotional text (170 at most; can be changed at any time without a new review):

```promo
Plan your movement ahead. Book a car with a driver for a few hours, a full day, several days or an airport trip, and see the price before you pay.
```

Description (4,000 at most):

```description
22 Logistics lets you book a car with a professional driver ahead of time, for yourself or for your company. Choose how long you need, tell us where to pick you up, and see the full price before you pay.

CHOOSE THE SCHEDULE THAT FITS
• 3, 6 or 10 hours for errands, meetings and full days out
• Multi-day trips within the state or to another state
• Airport pickup, drop-off or round trip

CLEAR PRICES
Your booking shows each charge on its own line, including extras and fuel where they apply. Pay securely by card or bank transfer through Paystack.

STAY IN THE PICTURE
• See your driver's name, car and plate number once a driver is assigned
• Get updates when your driver accepts, arrives and starts the trip
• Call or message your driver in the app
• See how much time is left, and extend the trip if you need longer

MADE FOR BUSINESS TOO
• Invite staff and choose what each person can do
• Set monthly spending limits
• See schedules, invoices and spending by department and by person
• Keep company trips and personal trips apart

SAFE SIGN-IN
Use Face ID or Touch ID, and add two-step verification with email codes or an authenticator app.

HELP WHEN YOU NEED IT
Contact support from inside the app and follow your request until it is resolved.

22 Logistics is based in Port Harcourt, Nigeria. Services depend on location and availability. Some areas may be closed from time to time, and the app tells you before you book.
```

Keywords (100 bytes at most; the app's own name is searched already, so it is left out):

```keywords
chauffeur,car hire,driver,ride,airport,transfer,Port Harcourt,Nigeria,travel,booking,taxi,rental
```

- Support URL: `https://22-logistics.com/contact`
- Marketing URL (optional): `https://22-logistics.com`
- Version: `1.1.0` (the box shows 1.0; change it to match the app)
- Copyright: `2026 22Logistics`
- Screenshots, in `docs/app-store/screenshots/customer`:
  - iPhone with Dynamic Island (medium display): `iphone-6.3`, 1206 × 2622
  - iPhone with Dynamic Island (large display), under View All Sizes in Media Manager: `iphone-6.9`, 1320 × 2868
  - iPad 13" display: `ipad-13`, 2064 × 2752

## App Review information

- Sign-in required: Yes
- User name and password: [an individual demo account]
- Contact: [first name, last name, phone starting with +234, email]

Notes:

```notes
22 Logistics is a service for booking a car with a driver in Nigeria. All payments are for real-world transport services, so they use Paystack and not in-app purchase.

Demo accounts (two-step verification is off on all of them):
- Individual: the account entered above
- Business owner: [email] / [password]
- Driver app, if you need the other side of a trip: [email] / [password]

How to review:
1. Sign in with the individual account.
2. Tap the car button, choose "3 Hours", and pick a date, a time and Port Harcourt addresses.
3. Continue to the summary and payment pages. You do not need to complete a payment.
4. The Trip tab shows a trip that is under way. The Bookings tab shows past trips.

Deleting an account: Account > Danger Zone > Delete Account.

Permissions: the microphone and camera are used only for calls between a customer and their driver. Photos are used only when the person picks one for a profile, a company logo or a support request. The app does not ask for location; addresses are typed in.
```

# Driver app (22 Logistics Driver)

## App information

Name:

```name
22 Logistics Driver
```

Subtitle:

```subtitle
Accept rides and manage trips
```

- Primary category: Business
- Secondary category: Travel
- Bundle ID: `com.vendoramarketplace.logisticsdriver`
- Privacy Policy URL: `https://22-logistics.com/privacy`

## Product page

Promotional text:

```promo
Go online, accept scheduled rides that suit you, and manage each trip from pickup to drop-off in one place.
```

Description:

```description
22 Logistics Driver is the app for drivers who work with 22 Logistics. Go online when you are ready, review ride requests, and manage each trip from pickup to drop-off.

CHOOSE YOUR RIDES
• Go online or offline when you want
• See the pickup, drop-off, date, length and fare before you accept
• Accept a request or pass on it

MANAGE EACH TRIP
• Mark when you arrive, start and finish
• Add stops along the way
• Call or message your passenger in the app

KEEP TRACK
• See your completed and cancelled trips
• Check your rating, hours and acceptance rate

YOUR PROFILE
• Register and upload your driver's licence for approval
• Keep your vehicle details up to date
• Sign in with Face ID or Touch ID, with optional two-step verification

You need an approved driver account to receive rides. Register in the app, add your vehicle and licence, and our team will review them.

Looking for a ride? Download the 22 Logistics customer app instead.
```

Keywords:

```keywords
chauffeur,job,ride,trips,fares,car,work,Port Harcourt,Nigeria,transport,requests,earn,taxi,partner
```

- Support URL: `https://22-logistics.com/contact`
- Marketing URL (optional): `https://22-logistics.com`
- Version: `1.1.0`
- Copyright: `2026 22Logistics`
- Screenshots, in `docs/app-store/screenshots/driver`:
  - iPhone with Dynamic Island (medium display): `iphone-6.3`, 1206 × 2622
  - iPhone with Dynamic Island (large display), under View All Sizes in Media Manager: `iphone-6.9`, 1320 × 2868
  - iPad 13" display: `ipad-13`, 2064 × 2752

## App Review information

- Sign-in required: Yes
- User name and password: [an approved driver demo account]
- Contact: [first name, last name, phone starting with +234, email]

Notes:

```notes
This app is for drivers who carry passengers booked through the 22 Logistics customer app. Any driver can register in the app; our team approves the licence before rides can be accepted.

The demo account is already approved and two-step verification is off. It has a trip under way (Active Trip tab) and past trips (History tab). To see a ride request arrive, book a ride in the customer app with this account: [email] / [password]

Deleting an account: Account > Danger Zone > Delete Account.

Permissions: the microphone and camera are used only for calls with the passenger. Photos are used only when the driver picks one for a profile, a licence or a support request. The app does not ask for location.
```

# Header and search results artwork

In App Store Connect, each slot takes one file: the video or the still image. Use the video; the still is the same picture as the video's first frame, in case a video is refused.

| Slot | Customer app | Driver app | Size |
| --- | --- | --- | --- |
| Header | `creative/customer/header.mp4` or `header.png` | `creative/driver/header.mp4` or `header.png` | 3840 × 1646 |
| Search Results | `creative/customer/search.mp4` or `search.png` | `creative/driver/search.mp4` or `search.png` | Video 1920 × 1280, image 3840 × 2560 |

The folders are inside `docs/app-store`. Each video is 8 seconds long at 30 frames a second, has no sound, and loops without a visible jump. The wording and the car sit inside Apple's safe area. Check the result with the Preview button in App Store Connect before submitting.

# App Privacy answers (both apps)

- Do you collect data? Yes
- Is any of it used for tracking? No
- Every item below: linked to the person, and used for App Functionality only

| Data type | Customer app | Driver app | Why |
| --- | --- | --- | --- |
| Name, Email Address, Phone Number | Yes | Yes | Account and contact about trips |
| Physical Address | Yes | Yes | Pickup, drop-off and stop addresses that are typed in |
| Emails or Text Messages | Yes | Yes | Chat between customer and driver |
| Photos or Videos | Yes | Yes | Profile photo, company logo, driver's licence, support attachments |
| Customer Support | Yes | Yes | Support requests and replies |
| Other User Content | Yes | No | Ratings and comments about drivers |
| Purchase History | Yes | No | Bookings and payments |
| User ID, Device ID | Yes | Yes | Account, notifications and remembered phones |
| Other Data Types | No | Yes | Driver's licence number |

Card details are entered on Paystack's page and never reach 22 Logistics.

# Other pages to fill in

- Age rating: answer No to violence, gambling, sexual content and so on. Answer Yes to messaging or chat, because customers and drivers can message each other.
- Price: Free
- Availability: Nigeria, or every country if customers book from abroad
- Content rights: no third-party content
- Export compliance: already answered in the app's settings (no non-exempt encryption)
- Sign in with Apple: already in both apps; Apple requires it because Google sign-in is offered
