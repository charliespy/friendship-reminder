//! Friendship Reminder's sheets from Apple on iPhone, which only Swift can show:
//! - Sign in with Apple (`ASAuthorizationController`): hands back Apple's identity token, which
//!   friends-account trades for a session, and a one-time code (used when deleting the account). It shows no web address, unlike a web sign-in sheet.
//! - Sharing more contacts, when the user shared only some with the app: opens the app's page in
//!   iOS Settings and waits for the user to come back. (Apple's sheet for this,
//!   `contactAccessPicker`, opens blank on iPhones from iOS 26 on.)
//!
//! Also one call the notification plugin gets wrong on iOS: clearing every booked reminder.
//!
//! It is only the sheets; what their answers mean is the app's business. On other platforms the
//! plugin is empty: the Mac signs in through the browser and can't share only some contacts.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_phone_sheets);

/// The sheets' handle, kept by the app.
pub struct PhoneSheets<R: Runtime> {
    #[cfg(target_os = "ios")]
    handle: tauri::plugin::PluginHandle<R>,
    #[cfg(not(target_os = "ios"))]
    _runtime: std::marker::PhantomData<fn() -> R>,
}

#[cfg(target_os = "ios")]
#[derive(serde::Serialize)]
struct SignInRequest<'a> {
    nonce: &'a str,
    attempt: &'a str,
}

#[cfg(target_os = "ios")]
#[derive(serde::Serialize)]
struct CloseRequest<'a> {
    attempt: &'a str,
}

#[cfg(target_os = "ios")]
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SignInResponse {
    id_token: Option<String>,
    #[serde(default)]
    code: Option<String>,
}

/// What Apple's sign-in sheet handed back.
#[derive(Debug, Clone)]
pub struct AppleSignIn {
    /// The identity token, to sign in with.
    pub id_token: String,
    /// The one-time authorization code (good for five minutes), to tell Apple to forget the app
    /// when the account is deleted. Apple almost always sends one.
    pub code: Option<String>,
}

#[cfg(not(target_os = "ios"))]
const ONLY_ON_IPHONE: &str = "Apple's sheets are only on iPhone.";

impl<R: Runtime> PhoneSheets<R> {
    /// Shows Sign in with Apple for `hashed_nonce` and waits: what Apple handed back, or `None` when
    /// the user closed the sheet (or `attempt` was closed first). Blocks the calling thread, so
    /// never call it on the main thread.
    pub fn sign_in_with_apple(
        &self,
        attempt: &str,
        hashed_nonce: &str,
    ) -> Result<Option<AppleSignIn>, String> {
        #[cfg(target_os = "ios")]
        {
            self.handle
                .run_mobile_plugin::<SignInResponse>(
                    "signInWithApple",
                    SignInRequest {
                        nonce: hashed_nonce,
                        attempt,
                    },
                )
                .map(|r| {
                    r.id_token.map(|id_token| AppleSignIn {
                        id_token,
                        code: r.code,
                    })
                })
                .map_err(|e| e.to_string())
        }
        #[cfg(not(target_os = "ios"))]
        {
            let _ = (attempt, hashed_nonce);
            Err(ONLY_ON_IPHONE.into())
        }
    }

    /// Closes `attempt`'s Sign in with Apple sheet: now if it's up, or as soon as it would open.
    /// Its call answers as if the user closed it.
    pub fn close_sign_in_with_apple(&self, attempt: &str) -> Result<(), String> {
        #[cfg(target_os = "ios")]
        {
            self.handle
                .run_mobile_plugin::<()>("closeSignInWithApple", CloseRequest { attempt })
                .map_err(|e| e.to_string())
        }
        #[cfg(not(target_os = "ios"))]
        {
            let _ = attempt;
            Err(ONLY_ON_IPHONE.into())
        }
    }

    /// Opens the app's page in iOS Settings (where the user can share more contacts) and waits for
    /// the user to come back to the app. Blocks the calling thread.
    pub fn open_settings_and_wait(&self) -> Result<(), String> {
        #[cfg(target_os = "ios")]
        {
            self.handle
                .run_mobile_plugin::<()>("openSettingsAndWait", ())
                .map_err(|e| e.to_string())
        }
        #[cfg(not(target_os = "ios"))]
        {
            Err(ONLY_ON_IPHONE.into())
        }
    }

    /// Cancels every reminder booked with iOS. (tauri-plugin-notification's `cancel_all` sends no
    /// arguments, which its iOS side refuses, and its `pending` can't read iOS's answer.)
    pub fn clear_booked_reminders(&self) -> Result<(), String> {
        #[cfg(target_os = "ios")]
        {
            self.handle
                .run_mobile_plugin::<()>("clearBookedReminders", ())
                .map_err(|e| e.to_string())
        }
        #[cfg(not(target_os = "ios"))]
        {
            Err(ONLY_ON_IPHONE.into())
        }
    }
}

/// Lets `app.phone_sheets()` reach the sheets.
pub trait PhoneSheetsExt<R: Runtime> {
    fn phone_sheets(&self) -> &PhoneSheets<R>;
}

impl<R: Runtime, T: tauri::Manager<R>> PhoneSheetsExt<R> for T {
    fn phone_sheets(&self) -> &PhoneSheets<R> {
        self.state::<PhoneSheets<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("phone-sheets")
        .setup(|app, _api| {
            #[cfg(target_os = "ios")]
            let state = PhoneSheets {
                handle: _api.register_ios_plugin(init_plugin_phone_sheets)?,
            };
            #[cfg(not(target_os = "ios"))]
            let state = PhoneSheets::<R> {
                _runtime: std::marker::PhantomData,
            };
            tauri::Manager::manage(app, state);
            Ok(())
        })
        .build()
}
