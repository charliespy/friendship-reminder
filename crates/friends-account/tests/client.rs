use std::cell::RefCell;

use friends_account::{
    parse_callback, AccountView, AuthError, Callback, Client, Config, Deletion, Nonce, Pkce,
    Response, Session, Transport,
};
use serde_json::{json, Value};

/// One request as sent: the URL, the headers and the body.
type Sent = (String, Vec<(String, String)>, String);

/// Answers every request with one canned response and remembers what was sent.
struct Fake {
    answer: Result<Response, String>,
    sent: RefCell<Vec<Sent>>,
}

impl Fake {
    fn new(status: u16, body: Value) -> Fake {
        Fake {
            answer: Ok(Response {
                status,
                body: body.to_string(),
            }),
            sent: RefCell::new(Vec::new()),
        }
    }

    fn offline() -> Fake {
        Fake {
            answer: Err("connection refused".to_string()),
            sent: RefCell::new(Vec::new()),
        }
    }
}

impl Transport for &Fake {
    fn post(&self, url: &str, headers: &[(&str, &str)], body: &str) -> Result<Response, String> {
        self.sent.borrow_mut().push((
            url.to_string(),
            headers
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
            body.to_string(),
        ));
        self.answer.clone()
    }
}

fn config() -> Config {
    Config::new(
        Some("https://example.supabase.co/"),
        Some("sb_publishable_test"),
    )
    .unwrap()
}

fn token_answer() -> Value {
    json!({
        "access_token": "access-1",
        "token_type": "bearer",
        "expires_in": 3600,
        "expires_at": 1_800_003_600,
        "refresh_token": "refresh-1",
        "user": { "id": "user-1", "email": "ada@example.com" }
    })
}

#[test]
fn a_build_without_both_settings_has_no_account() {
    assert_eq!(Config::new(None, Some("key")), None);
    assert_eq!(Config::new(Some("https://x.supabase.co"), None), None);
    assert_eq!(Config::new(Some(" "), Some("key")), None);
    assert_eq!(config().url, "https://example.supabase.co");
}

#[test]
fn the_sign_in_page_carries_the_provider_return_address_and_challenge() {
    let fake = Fake::new(200, json!({}));
    let pkce = Pkce::from_verifier("verifier".into());
    let url = Client::new(config(), &fake).authorize_url(
        "apple",
        "http://127.0.0.1:50123/auth/callback",
        &pkce,
    );
    assert_eq!(
        url,
        format!(
            "https://example.supabase.co/auth/v1/authorize?provider=apple\
             &redirect_to=http%3A%2F%2F127.0.0.1%3A50123%2Fauth%2Fcallback\
             &code_challenge={}&code_challenge_method=s256",
            pkce.challenge
        )
    );
    assert!(fake.sent.borrow().is_empty());
}

#[test]
fn the_code_is_traded_with_the_verifier() {
    let fake = Fake::new(200, token_answer());
    let session = Client::new(config(), &fake)
        .exchange_code("code-1", "verifier-1", 1_800_000_000)
        .unwrap();
    assert_eq!(
        session,
        Session {
            access_token: "access-1".into(),
            refresh_token: "refresh-1".into(),
            expires_at: 1_800_003_600,
            user_id: "user-1".into(),
            email: Some("ada@example.com".into()),
        }
    );
    let sent = fake.sent.borrow();
    let (url, headers, body) = &sent[0];
    assert_eq!(
        url,
        "https://example.supabase.co/auth/v1/token?grant_type=pkce"
    );
    assert!(headers.contains(&("apikey".into(), "sb_publishable_test".into())));
    assert_eq!(
        serde_json::from_str::<Value>(body).unwrap(),
        json!({ "auth_code": "code-1", "code_verifier": "verifier-1" })
    );
}

#[test]
fn the_browser_comes_back_with_a_code_or_a_reason() {
    assert_eq!(
        parse_callback("/auth/callback?code=ab%2Dc+d"),
        Callback::Code("ab-c d".into())
    );
    assert_eq!(
        parse_callback("/auth/callback?error=access_denied&error_description=User+cancelled%20it"),
        Callback::Failed("User cancelled it".into())
    );
    assert_eq!(
        parse_callback("/auth/callback?error=server_error"),
        Callback::Failed("server_error".into())
    );
    // No answer at all (fetched ahead of time, a reload): ignored, so the real answer can still come.
    assert_eq!(parse_callback("/auth/callback"), Callback::Other);
    assert_eq!(parse_callback("/auth/callback?code="), Callback::Other);
    assert_eq!(parse_callback("/favicon.ico"), Callback::Other);
    // A stray % is kept, not an error.
    assert_eq!(
        parse_callback("/auth/callback?code=50%"),
        Callback::Code("50%".into())
    );
}

#[test]
fn expiry_comes_from_expires_in_when_expires_at_is_missing() {
    let mut answer = token_answer();
    answer.as_object_mut().unwrap().remove("expires_at");
    let fake = Fake::new(200, answer);
    let session = Client::new(config(), &fake)
        .refresh("refresh-0", 1_000)
        .unwrap();
    assert_eq!(session.expires_at, 4_600);
    let sent = fake.sent.borrow();
    assert!(sent[0].0.ends_with("grant_type=refresh_token"));
    assert_eq!(
        serde_json::from_str::<Value>(&sent[0].2).unwrap(),
        json!({ "refresh_token": "refresh-0" })
    );
}

#[test]
fn a_hidden_or_empty_email_is_none() {
    let mut answer = token_answer();
    answer["user"]["email"] = json!("");
    let fake = Fake::new(200, answer);
    let session = Client::new(config(), &fake).refresh("r", 0).unwrap();
    assert_eq!(session.email, None);
}

#[test]
fn a_refused_refresh_is_rejected_with_supabases_message() {
    let fake = Fake::new(
        400,
        json!({ "code": 400, "error_code": "refresh_token_not_found", "msg": "Invalid Refresh Token" }),
    );
    let err = Client::new(config(), &fake).refresh("old", 0).unwrap_err();
    assert_eq!(err, AuthError::Rejected("Invalid Refresh Token".into()));
}

#[test]
fn only_a_dead_session_is_a_rejection() {
    // A wrong or rotated app key is refused, but says nothing about the session.
    let fake = Fake::new(401, json!({ "message": "Invalid API key" }));
    let err = Client::new(config(), &fake).refresh("r", 0).unwrap_err();
    assert_eq!(err, AuthError::Refused("Invalid API key".into()));
    assert!(!err.session_is_dead());
    let fake = Fake::new(
        400,
        json!({ "error_code": "session_expired", "msg": "Session expired" }),
    );
    assert!(Client::new(config(), &fake)
        .refresh("r", 0)
        .unwrap_err()
        .session_is_dead());
}

#[test]
fn ending_a_session_refreshes_an_expired_access_token_first() {
    let expired = Session {
        access_token: "old-access".into(),
        refresh_token: "refresh-0".into(),
        expires_at: 100,
        user_id: "u".into(),
        email: None,
    };
    // The fake answers the refresh with a fresh session, then the logout (which ignores the body).
    let fake = Fake::new(200, token_answer());
    Client::new(config(), &fake)
        .end_session(&expired, 1_000)
        .unwrap();
    let sent = fake.sent.borrow();
    assert!(sent[0].0.ends_with("grant_type=refresh_token"));
    assert!(sent[1].0.ends_with("/logout?scope=local"));
    assert!(sent[1]
        .1
        .contains(&("Authorization".into(), "Bearer access-1".into())));

    // A live one is ended with its own token.
    let fake = Fake::new(204, json!({}));
    Client::new(config(), &fake)
        .end_session(&expired, 0)
        .unwrap();
    assert!(fake.sent.borrow()[0]
        .1
        .contains(&("Authorization".into(), "Bearer old-access".into())));

    // An already dead one has nothing left to end.
    let fake = Fake::new(400, json!({ "error_code": "refresh_token_not_found" }));
    Client::new(config(), &fake)
        .end_session(&expired, 1_000)
        .unwrap();
}

#[test]
fn offline_and_server_errors_are_not_rejections() {
    let offline = Fake::offline();
    assert!(matches!(
        Client::new(config(), &offline).refresh("r", 0),
        Err(AuthError::Unreachable(_))
    ));
    for status in [500, 503, 429] {
        let fake = Fake::new(status, json!({ "message": "busy" }));
        assert_eq!(
            Client::new(config(), &fake).refresh("r", 0),
            Err(AuthError::Server("busy".into()))
        );
    }
}

#[test]
fn a_strange_answer_is_a_server_error() {
    let fake = Fake::new(200, json!({ "access_token": "a" }));
    assert!(matches!(
        Client::new(config(), &fake).refresh("r", 0),
        Err(AuthError::Server(_))
    ));
}

#[test]
fn signing_out_sends_the_access_token_and_accepts_an_already_dead_session() {
    for status in [204, 401, 403, 404] {
        let fake = Fake::new(status, json!({}));
        Client::new(config(), &fake).sign_out("access-1").unwrap();
        let sent = fake.sent.borrow();
        assert_eq!(
            sent[0].0,
            "https://example.supabase.co/auth/v1/logout?scope=local"
        );
        assert!(sent[0]
            .1
            .contains(&("Authorization".into(), "Bearer access-1".into())));
    }
    let fake = Fake::new(500, json!({}));
    assert!(Client::new(config(), &fake).sign_out("a").is_err());
}

#[test]
fn a_session_needs_a_refresh_a_minute_before_it_expires() {
    let session = Session {
        access_token: "a".into(),
        refresh_token: "r".into(),
        expires_at: 1_000,
        user_id: "u".into(),
        email: None,
    };
    assert!(!session.needs_refresh(939));
    assert!(session.needs_refresh(940));
    assert!(session.needs_refresh(2_000));
}

#[test]
fn the_challenge_is_the_rfc_7636_example() {
    // The worked example in RFC 7636, appendix B.
    assert_eq!(
        Pkce::from_verifier("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk".into()).challenge,
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    );
    let a = Pkce::new().unwrap();
    let b = Pkce::new().unwrap();
    assert_eq!(a.verifier.len(), 43);
    assert_ne!(a.verifier, b.verifier);
}

#[test]
fn the_account_view_is_tagged_for_the_ui() {
    assert_eq!(
        serde_json::to_value(AccountView::SignedOut { warning: None }).unwrap(),
        json!({ "status": "signedOut", "warning": null })
    );
    assert_eq!(
        serde_json::to_value(AccountView::Unavailable {
            reason: "no".into()
        })
        .unwrap(),
        json!({ "status": "unavailable", "reason": "no" })
    );
    assert_eq!(
        serde_json::to_value(AccountView::SignedIn {
            email: Some("ada@example.com".into()),
            warning: None,
        })
        .unwrap(),
        json!({ "status": "signedIn", "email": "ada@example.com", "warning": null })
    );
}

#[test]
fn apples_identity_token_is_traded_with_the_raw_nonce() {
    let fake = Fake::new(200, token_answer());
    let nonce = Nonce::from_raw("nonce-1".into());
    let session = Client::new(config(), &fake)
        .sign_in_with_id_token("apple", "token-1", &nonce, 1_800_000_000)
        .unwrap();
    assert_eq!(session.user_id, "user-1");
    let sent = fake.sent.borrow();
    let (url, _, body) = &sent[0];
    assert_eq!(
        url,
        "https://example.supabase.co/auth/v1/token?grant_type=id_token"
    );
    assert_eq!(
        serde_json::from_str::<Value>(body).unwrap(),
        json!({ "provider": "apple", "id_token": "token-1", "nonce": "nonce-1" })
    );
}

#[test]
fn apple_gets_the_nonce_hashed_in_hex() {
    // SHA-256 of "abc".
    assert_eq!(
        Nonce::from_raw("abc".into()).hashed,
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    let a = Nonce::new().unwrap();
    let b = Nonce::new().unwrap();
    assert_ne!(a.raw, b.raw);
    assert_eq!(a.hashed.len(), 64);
}

#[test]
fn deleting_the_account_sends_who_asks_and_apples_code() {
    let fake = Fake::new(200, json!({ "deleted": true }));
    let client = Client::new(config(), &fake);
    assert_eq!(
        client.delete_account("access-1", Some("apple-code")),
        Ok(())
    );
    let sent = fake.sent.borrow();
    let (url, headers, body) = &sent[0];
    assert_eq!(
        url,
        "https://example.supabase.co/functions/v1/delete-account"
    );
    assert!(headers.contains(&("Authorization".to_string(), "Bearer access-1".to_string())));
    assert!(headers.contains(&("apikey".to_string(), "sb_publishable_test".to_string())));
    assert_eq!(
        serde_json::from_str::<Value>(body).unwrap(),
        json!({ "appleCode": "apple-code" })
    );
}

#[test]
fn deleting_from_the_mac_sends_no_apple_code() {
    let fake = Fake::new(200, json!({ "deleted": true }));
    let client = Client::new(config(), &fake);
    assert_eq!(client.delete_account("access-1", None), Ok(()));
    let body = fake.sent.borrow()[0].2.clone();
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap(),
        json!({ "appleCode": null })
    );
}

#[test]
fn a_delete_that_fails_says_why_and_whether_the_sign_in_is_dead() {
    let client = |status, body| {
        let fake = Fake::new(status, body);
        Client::new(config(), &fake).delete_account("access-1", None)
    };
    let dead = client(
        401,
        json!({ "error_code": "session_not_found", "msg": "no session" }),
    );
    assert!(dead.as_ref().unwrap_err().session_is_dead());
    assert_eq!(
        client(409, json!({ "error_code": "other_apple_id" })),
        Err(AuthError::OtherAppleId)
    );
    assert!(matches!(
        client(502, json!({ "msg": "couldn't delete" })),
        Err(AuthError::Server(_))
    ));
    // Not deployed yet, say: the sign-in is fine, so it's kept.
    let missing = client(404, json!({ "msg": "Requested function was not found" }));
    assert!(matches!(missing, Err(AuthError::Refused(_))));
    let offline = Fake::offline();
    assert!(matches!(
        Client::new(config(), &offline).delete_account("access-1", None),
        Err(AuthError::Unreachable(_))
    ));
}

/// Answers requests in turn, one canned response each.
struct Seq(RefCell<Vec<(u16, Value)>>, RefCell<Vec<String>>);

impl Transport for &Seq {
    fn post(&self, _url: &str, headers: &[(&str, &str)], _body: &str) -> Result<Response, String> {
        let bearer = headers
            .iter()
            .find(|(k, _)| *k == "Authorization")
            .map(|(_, v)| v.to_string())
            .unwrap_or_default();
        self.1.borrow_mut().push(bearer);
        let (status, body) = self.0.borrow_mut().remove(0);
        Ok(Response {
            status,
            body: body.to_string(),
        })
    }
}

fn seq(answers: Vec<(u16, Value)>) -> Seq {
    Seq(RefCell::new(answers), RefCell::new(Vec::new()))
}

fn signed_in(token: &str) -> Session {
    Session {
        access_token: token.into(),
        refresh_token: "refresh".into(),
        expires_at: 2_000_000_000,
        user_id: "user-1".into(),
        email: None,
    }
}

/// The server turning the access token down.
fn dead() -> (u16, Value) {
    (401, json!({ "error_code": "session_not_found" }))
}

#[test]
fn a_turned_down_token_is_renewed_once_for_a_deletion() {
    let fake = seq(vec![dead(), (200, json!({ "deleted": true }))]);
    let client = Client::new(config(), &fake);
    let renewed = client.delete_account_renewing(&signed_in("old"), Some("code"), || {
        Ok(Some(signed_in("new")))
    });
    assert_eq!(renewed, Ok(Deletion::Deleted));
    assert_eq!(*fake.1.borrow(), vec!["Bearer old", "Bearer new"]);

    // Turned down again: it says so, without a third try.
    let fake = seq(vec![dead(), dead()]);
    let client = Client::new(config(), &fake);
    let again =
        client.delete_account_renewing(&signed_in("old"), None, || Ok(Some(signed_in("new"))));
    assert!(again.unwrap_err().session_is_dead());
}

#[test]
fn a_deletion_stops_when_signed_out_meanwhile_or_renewing_fails() {
    let fake = seq(vec![dead()]);
    let client = Client::new(config(), &fake);
    assert_eq!(
        client.delete_account_renewing(&signed_in("old"), None, || Ok(None)),
        Ok(Deletion::SignedOut)
    );
    let fake = seq(vec![dead()]);
    let client = Client::new(config(), &fake);
    let offline = client.delete_account_renewing(&signed_in("old"), None, || {
        Err(AuthError::Unreachable("offline".into()))
    });
    assert!(matches!(offline, Err(AuthError::Unreachable(_))));
    // Other failures aren't the token's: no renewing.
    let fake = seq(vec![(502, json!({ "msg": "down" }))]);
    let client = Client::new(config(), &fake);
    let down = client.delete_account_renewing(&signed_in("old"), None, || panic!("not renewed"));
    assert!(matches!(down, Err(AuthError::Server(_))));
}

#[test]
fn an_account_found_gone_counts_as_deleted() {
    // Renewing finds the account deleted already (from another device, say).
    let fake = seq(vec![dead()]);
    let client = Client::new(config(), &fake);
    let gone = client.delete_account_renewing(&signed_in("old"), None, || {
        Err(AuthError::Gone("User not found".into()))
    });
    assert_eq!(gone, Ok(Deletion::Deleted));
    // And a refresh that finds it so says so.
    let fake = Fake::new(
        403,
        json!({ "error_code": "user_not_found", "msg": "User from sub claim in JWT does not exist" }),
    );
    let err = Client::new(config(), &fake)
        .refresh("refresh", 0)
        .unwrap_err();
    assert!(err.account_is_gone());
    assert!(err.session_is_dead());
}
