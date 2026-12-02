# Security

## Reporting a problem

Please don't open a public issue for a security problem. Report it privately through
GitHub: on this repository, go to **Security → Report a vulnerability**. You'll get a reply
within a week.

## What Friendship Reminder keeps

Friendship Reminder stores your list of people, blocked dates and settings in one JSON file on
each device: on the Mac in `~/Library/Application Support/io.github.charliespy.friends/`, on
iPhone in the app's own data folder. Notifications are local notifications. On the Mac the app
sends each one when it is due; on iPhone it hands iOS the coming ones ahead of time (up to 60,
each with the person's name in it), since iOS stops the app soon after it leaves the screen. iOS
keeps them until the app next opens and books them again, so a change made on another device
reaches them only then. There are no analytics. Unless you sign in, your people, blocked dates
and settings never leave the device, apart from the backups you make of it (Time Machine on the
Mac, iCloud or computer backups on iPhone).

Signing in is optional. You can sign in with Apple to a Friendship Reminder account, which keeps
your list in sync between the Mac and iPhone apps. Only then does Friendship Reminder use the
network. On the Mac it opens Sign in with Apple in your browser and listens on a one-off
`127.0.0.1` address until the browser comes back (for up to 10 minutes); on iPhone Apple's own
Sign in with Apple sheet hands the app a token from Apple, made for this one sign-in.
Either way, it talks to the Friendship Reminder account server (run on Supabase) to sign you in,
to check and renew your sign-in (at launch, for example) and to sign you out. The account server
gets what Apple shares when you sign in: an account ID and your email address, or Apple's private
relay address if you chose to hide it. Friendship Reminder keeps the session in the device's
Keychain.

While you're signed in, Friendship Reminder syncs your list with the account: each person's name, how often to
reach out and when you were last in touch; each blocked range's dates and label; and the "which
days count" setting. It sends them when they change and checks for changes from your other devices
every few minutes (on iPhone, while the app is open). Deleting something keeps an empty row on the
server saying it was deleted, so your other devices delete it too. The database's rules let each
account read and write only its own rows; signed-out requests get nothing. Reminder dates, which
reminders were sent and the other settings stay on the device. Once you sign in, your list belongs
to your account: signing out uploads anything not sent yet, then takes the list (people, blocked
dates and the day setting) off the device; signing in again brings it back. If a sign-in ends by
itself (it expired, say) with changes that never reached the account, they are kept in a copy next
to the data file (`friends.json.signed-out-<n>`). If you never sign in, Friendship Reminder sends nothing about you over
the network.

**Delete Account** (in Settings, while signed in) deletes your account for good: the account
server deletes you from its users, and the database deletes everything synced to your account
with you. Your list is deleted from the device you delete from too; your other devices are signed
out the next time they renew their sign-in, and delete their copy then. On iPhone,
Apple's Sign in with Apple sheet asks you to confirm first, and its one-time code lets the account
server tell Apple to revoke the app's access, so Friendship Reminder leaves the list of apps using
your Apple ID. (On the Mac you signed in through the browser, so there is no such code; remove the
app in your Apple ID settings under Sign in with Apple if you like.) The deletion runs in the
account server's `delete-account` function (`supabase/functions/`), which holds the keys it needs;
the app sends only your sign-in and Apple's code.

### Updates (Mac)

The Mac app looks for a new version of itself a moment after it opens and then once a day, unless
you turn off **Check for updates automatically** in Settings › General (on that Mac). It asks
GitHub for the latest release's `latest.json`, which says the newest version and where its update
is; the request carries nothing about you or your list. When there's a new version, the app says
so in the menu bar list and in Settings, and installs it only when you click **Install and
Restart**. An update installs only if it is signed with the app's own key (its public half is in
`src-tauri/tauri.conf.json`); anything else is refused. The iPhone app is updated through
TestFlight (and later the App Store) instead.

### Contacts

Add person › Import from Contacts (and the same step when you first open the app) lists the people
in your Contacts so you can pick who to add. The app says what it reads before macOS or iOS asks you,
and you can say no; you can still type names in. On iPhone you can share just some contacts: the app
then sees only those, and you can share more later in iOS Settings. Friendship Reminder reads only names (and, to spot people already in your
list, the web addresses on a card), never phone numbers, email addresses, addresses, birthdays or
photos. For each person you add, it keeps:

- their name, like any name you type in (synced while you're signed in);
- this device's id for their card, so the app can find the card again. It stays on the device and
  is never synced;
- a link written onto their card in Contacts, labelled "Friendship Reminder", for example
  `io.github.charliespy.friends://person/3f2a…`. The code at the end is the app's random id for the
  person, which says nothing about them. Contacts syncs the card (with iCloud), so your other
  devices find the person's card by this link, and tapping it opens Friendship Reminder at that
  person (the app registers this kind of link for that). It's the only change the app makes to your contacts,
  and only on the cards of people you add; you can delete it from the card at any time.

### Files you add people from

Add person › Add from a file reads the file you pick (a spreadsheet or a list of names) on your Mac
or iPhone, to show who's in it. The file never leaves the device, and the app keeps nothing from it
but the names, how often and the last time in touch of the people you add, like any you type in.

## Supported versions

Only the latest release gets fixes.
