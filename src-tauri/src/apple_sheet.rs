//! Apple's own Sign in with Apple sheet, which hands the app an identity token (traded for a session)
//! and a one-time code (used when deleting the account). On iPhone it comes from the phone-sheets
//! plugin's Swift; on the Mac (App Store builds: the sheet needs the Mac App Store's profile) it's
//! AuthenticationServices called from here, attached to the Settings window.

#[cfg(target_os = "ios")]
use tauri::AppHandle;

/// What Apple's sheet hands back once the user signs in.
pub struct AppleSignIn {
    /// The identity token (a JWT naming the user, with the nonce's hash in it).
    pub id_token: String,
    /// The one-time authorization code (good for five minutes), when Apple gives one.
    pub code: Option<String>,
}

/// Shows the sheet for sign-in `attempt` and waits for it (call it off the main thread). `None`:
/// closed without signing in, or closed by [`close`].
#[cfg(target_os = "ios")]
pub fn show(
    app: &AppHandle,
    attempt: &str,
    hashed_nonce: &str,
) -> Result<Option<AppleSignIn>, String> {
    use tauri_plugin_phone_sheets::PhoneSheetsExt;
    Ok(app
        .phone_sheets()
        .sign_in_with_apple(attempt, hashed_nonce)?
        .map(|b| AppleSignIn {
            id_token: b.id_token,
            code: b.code,
        }))
}

/// Closes sign-in `attempt`'s sheet, or stops it from opening if it hasn't yet.
#[cfg(target_os = "ios")]
pub fn close(app: &AppHandle, attempt: &str) -> Result<(), String> {
    use tauri_plugin_phone_sheets::PhoneSheetsExt;
    app.phone_sheets().close_sign_in_with_apple(attempt)
}

#[cfg(target_os = "macos")]
pub use mac::{close, show};

#[cfg(target_os = "macos")]
mod mac {
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::sync::mpsc::{channel, Sender};

    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, ProtocolObject};
    use objc2::{
        define_class, msg_send, AllocAnyThread, DefinedClass, MainThreadMarker, MainThreadOnly,
    };
    use objc2_app_kit::NSWindow;
    use objc2_authentication_services::{
        ASAuthorization, ASAuthorizationAppleIDCredential, ASAuthorizationAppleIDProvider,
        ASAuthorizationController, ASAuthorizationControllerDelegate,
        ASAuthorizationControllerPresentationContextProviding, ASAuthorizationError,
        ASAuthorizationErrorDomain, ASAuthorizationRequest, ASAuthorizationScopeEmail,
    };
    use objc2_foundation::{NSArray, NSData, NSError, NSObject, NSObjectProtocol, NSString};
    use tauri::{AppHandle, Manager};

    use super::AppleSignIn;

    type Answer = Result<Option<AppleSignIn>, String>;

    /// The window the sheet attaches to: Settings, where Sign in and Delete Account are.
    const WINDOW: &str = "preferences";

    thread_local! {
        /// The sheets showing, by attempt (only touched on the main thread). Apple's controller holds
        /// its delegate weakly, so this keeps each sheet (and through it, its controller) alive.
        static SHOWING: RefCell<HashMap<String, Retained<Sheet>>> = RefCell::new(HashMap::new());
        /// The attempt closed before its sheet opened: it doesn't open. (One sign-in at a time, so
        /// one is enough, and a later attempt replaces it rather than piling up.)
        static CLOSED: RefCell<Option<String>> = const { RefCell::new(None) };
        /// Sheets that have answered, released on a later turn of the main loop rather than inside
        /// Apple's own callback, which may still be using its controller.
        static RETIRED: RefCell<Vec<Retained<Sheet>>> = const { RefCell::new(Vec::new()) };
    }

    pub struct Ivars {
        app: AppHandle,
        attempt: String,
        window: Retained<NSWindow>,
        controller: RefCell<Option<Retained<ASAuthorizationController>>>,
        answer: RefCell<Option<Sender<Answer>>>,
    }

    define_class!(
        /// One sheet: Apple's controller tells it how the sheet ended, and asks it where to show.
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "FriendsAppleSheet"]
        #[ivars = Ivars]
        pub struct Sheet;

        unsafe impl NSObjectProtocol for Sheet {}

        unsafe impl ASAuthorizationControllerDelegate for Sheet {
            #[unsafe(method(authorizationController:didCompleteWithAuthorization:))]
            fn did_complete(
                &self,
                _controller: &ASAuthorizationController,
                authorization: &ASAuthorization,
            ) {
                self.answer(signed_in(authorization));
            }

            #[unsafe(method(authorizationController:didCompleteWithError:))]
            fn did_fail(&self, _controller: &ASAuthorizationController, error: &NSError) {
                let cancelled = &*error.domain() == unsafe { ASAuthorizationErrorDomain }
                    && error.code() == ASAuthorizationError::Canceled.0;
                self.answer(if cancelled {
                    Ok(None)
                } else {
                    Err(crate::plain(
                        "Sign in with Apple didn't finish. Try again.",
                        error.localizedDescription(),
                    ))
                });
            }
        }

        unsafe impl ASAuthorizationControllerPresentationContextProviding for Sheet {
            #[unsafe(method_id(presentationAnchorForAuthorizationController:))]
            fn anchor(&self, _controller: &ASAuthorizationController) -> Retained<NSWindow> {
                self.ivars().window.clone()
            }
        }
    );

    impl Sheet {
        fn new(
            mtm: MainThreadMarker,
            app: &AppHandle,
            attempt: &str,
            window: Retained<NSWindow>,
            answer: Sender<Answer>,
        ) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(Ivars {
                app: app.clone(),
                attempt: attempt.to_string(),
                window,
                controller: RefCell::new(None),
                answer: RefCell::new(Some(answer)),
            });
            unsafe { msg_send![super(this), init] }
        }

        /// Answers the waiting sign-in once, and forgets the sheet.
        fn answer(&self, answer: Answer) {
            if let Some(tx) = self.ivars().answer.borrow_mut().take() {
                let _ = tx.send(answer);
            }
            let gone = SHOWING.with(|s| s.borrow_mut().remove(&self.ivars().attempt));
            if let Some(gone) = gone {
                // Not released here: this may be inside the controller's callback, and the sheet
                // holds the last reference to the controller (and to `self`).
                RETIRED.with(|r| r.borrow_mut().push(gone));
                let _ = self.ivars().app.run_on_main_thread(|| {
                    let retired = RETIRED.with(|r| std::mem::take(&mut *r.borrow_mut()));
                    drop(retired);
                });
            }
        }
    }

    /// The token and code from a finished sheet.
    fn signed_in(authorization: &ASAuthorization) -> Answer {
        let credential = unsafe { authorization.credential() };
        let credential: &AnyObject = (*credential).as_ref();
        let Some(credential) = credential.downcast_ref::<ASAuthorizationAppleIDCredential>() else {
            return Err("Apple didn't hand back a sign-in.".into());
        };
        let text = |d: Option<Retained<NSData>>| d.and_then(|d| String::from_utf8(d.to_vec()).ok());
        let Some(id_token) = text(unsafe { credential.identityToken() }) else {
            return Err("Apple didn't hand back a sign-in.".into());
        };
        Ok(Some(AppleSignIn {
            id_token,
            code: text(unsafe { credential.authorizationCode() }),
        }))
    }

    /// Shows the sheet over Settings for sign-in `attempt` and waits for it (call it off the main
    /// thread). `None`: closed without signing in, or closed by [`close`].
    pub fn show(app: &AppHandle, attempt: &str, hashed_nonce: &str) -> Answer {
        let (tx, rx) = channel();
        let window = app
            .get_webview_window(WINDOW)
            .ok_or("Open Settings to sign in.")?;
        let (attempt, nonce) = (attempt.to_string(), hashed_nonce.to_string());
        let handle = app.clone();
        app.run_on_main_thread(move || {
            let Some(mtm) = MainThreadMarker::new() else {
                let _ = tx.send(Err("Couldn't open Sign in with Apple. Try again.".into()));
                return;
            };
            if CLOSED.with(|c| c.borrow_mut().take()).as_deref() == Some(attempt.as_str()) {
                let _ = tx.send(Ok(None));
                return;
            }
            let ns_window = match window.ns_window() {
                // SAFETY: Tauri hands back the window's NSWindow, alive while the window is.
                Ok(ptr) => match unsafe { Retained::retain(ptr.cast::<NSWindow>()) } {
                    Some(w) => w,
                    None => {
                        let _ = tx.send(Err("Open Settings to sign in.".into()));
                        return;
                    }
                },
                Err(e) => {
                    let _ = tx.send(Err(crate::plain(
                        "Couldn't open Sign in with Apple. Try again.",
                        e,
                    )));
                    return;
                }
            };
            let sheet = Sheet::new(mtm, &handle, &attempt, ns_window, tx);
            unsafe {
                let request = ASAuthorizationAppleIDProvider::new().createRequest();
                request
                    .setRequestedScopes(Some(&NSArray::from_slice(&[ASAuthorizationScopeEmail])));
                request.setNonce(Some(&NSString::from_str(&nonce)));
                let request: Retained<ASAuthorizationRequest> =
                    Retained::into_super(Retained::into_super(request));
                let controller = ASAuthorizationController::initWithAuthorizationRequests(
                    ASAuthorizationController::alloc(),
                    &NSArray::from_retained_slice(&[request]),
                );
                controller.setDelegate(Some(ProtocolObject::from_ref(&*sheet)));
                controller.setPresentationContextProvider(Some(ProtocolObject::from_ref(&*sheet)));
                *sheet.ivars().controller.borrow_mut() = Some(controller.clone());
                SHOWING.with(|s| s.borrow_mut().insert(attempt.clone(), sheet));
                controller.performRequests();
            }
        })
        .map_err(|e| crate::plain("Couldn't open Sign in with Apple. Try again.", e))?;
        rx.recv()
            .unwrap_or_else(|_| Err("Sign in with Apple stopped. Try again.".into()))
    }

    /// Closes sign-in `attempt`'s sheet (its sign-in answers `None`), or stops it from opening if it
    /// hasn't yet.
    pub fn close(app: &AppHandle, attempt: &str) -> Result<(), String> {
        let attempt = attempt.to_string();
        app.run_on_main_thread(move || {
            let showing = SHOWING.with(|s| s.borrow().get(&attempt).cloned());
            match showing {
                Some(sheet) => {
                    let controller = sheet.ivars().controller.borrow().clone();
                    if let Some(controller) = controller {
                        unsafe { controller.cancel() };
                    }
                    // Cancelling tells the delegate (cancelled); answer anyway in case it doesn't.
                    sheet.answer(Ok(None));
                }
                None => CLOSED.with(|c| *c.borrow_mut() = Some(attempt)),
            }
        })
        .map_err(|e| crate::plain("Couldn't close Sign in with Apple.", e))
    }
}
