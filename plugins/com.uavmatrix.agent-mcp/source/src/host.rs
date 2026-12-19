//! MavCraft, as the tools see it: host API calls (through
//! `mavcraft_plugins::native_api::Client`, or a fake in tests) and the jobs
//! MavCraft told us about (`job` notifications), which long polls wait on.

use std::collections::HashMap;
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

use mavcraft_plugins::native_api::{code, Client, ClientError};
use serde_json::Value;

/// Why a host API call failed.
#[derive(Debug, Clone, PartialEq)]
pub enum HostError {
    /// MavCraft refused it (no such vehicle, the gate said no...).
    Refused(String),
    /// The plugin lacks a permission, or the pilot hasn't agreed to it.
    NotPermitted(String),
    /// MavCraft isn't answering (stopping, busy).
    Unavailable(String),
    /// The call itself was wrong (a bug here, or bad arguments passed on).
    Bad(String),
}

impl HostError {
    pub fn message(&self) -> &str {
        match self {
            HostError::Refused(m)
            | HostError::NotPermitted(m)
            | HostError::Unavailable(m)
            | HostError::Bad(m) => m,
        }
    }

    /// The short code agents see.
    pub fn kind(&self) -> &'static str {
        match self {
            HostError::Refused(_) => "refused",
            HostError::NotPermitted(_) => "not_permitted",
            HostError::Unavailable(_) => "unavailable",
            HostError::Bad(_) => "bad_arguments",
        }
    }
}

impl From<ClientError> for HostError {
    fn from(e: ClientError) -> HostError {
        match e {
            ClientError::Rpc(r) => match r.code {
                code::REFUSED => HostError::Refused(r.message),
                code::NOT_PERMITTED => HostError::NotPermitted(r.message),
                code::INVALID_PARAMS | code::TOO_LARGE => HostError::Bad(r.message),
                _ => HostError::Unavailable(r.message),
            },
            other => HostError::Unavailable(other.to_string()),
        }
    }
}

/// The host API, as the tools call it.
pub trait Host: Send + Sync {
    fn call(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, HostError>;
}

/// At most this many host calls wait for their answer at once (MavCraft
/// takes 8; one is kept for the program's own calls).
pub const MAX_HOST_CALLS: usize = 6;

/// The real host: MavCraft over stdin/stdout, with at most
/// [`MAX_HOST_CALLS`] calls at once (more wait their turn).
pub struct ClientHost {
    client: std::sync::Arc<Client>,
    busy: Mutex<usize>,
    free: Condvar,
}

impl ClientHost {
    pub fn new(client: std::sync::Arc<Client>) -> ClientHost {
        ClientHost {
            client,
            busy: Mutex::new(0),
            free: Condvar::new(),
        }
    }
}

impl Host for ClientHost {
    fn call(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, HostError> {
        let end = Instant::now() + timeout;
        {
            let mut n = self.busy.lock().unwrap();
            while *n >= MAX_HOST_CALLS {
                let left = end.saturating_duration_since(Instant::now());
                if left.is_zero() {
                    return Err(HostError::Unavailable("MavCraft is busy".into()));
                }
                n = self.free.wait_timeout(n, left).unwrap().0;
            }
            *n += 1;
        }
        let left = end
            .saturating_duration_since(Instant::now())
            .max(Duration::from_millis(100));
        let r = self.client.call_within(method, params, left);
        *self.busy.lock().unwrap() -= 1;
        self.free.notify_one();
        r.map_err(HostError::from)
    }
}

/// The newest snapshot of each job MavCraft told us about.
#[derive(Default)]
pub struct Jobs {
    by_id: Mutex<HashMap<u64, Value>>,
    changed: Condvar,
}

fn version(j: &Value) -> u64 {
    j.get("version").and_then(Value::as_u64).unwrap_or(0)
}

impl Jobs {
    /// A job snapshot (from a `job` notification or a call): kept if newer.
    pub fn update(&self, job: &Value) {
        let Some(id) = job.get("id").and_then(Value::as_u64) else {
            return;
        };
        let mut m = self.by_id.lock().unwrap();
        if m.get(&id).is_none_or(|old| version(job) >= version(old)) {
            m.insert(id, job.clone());
            // Only the jobs of this run: an agent never sees thousands.
            if m.len() > 200 {
                if let Some(oldest) = m.keys().min().copied() {
                    m.remove(&oldest);
                }
            }
        }
        drop(m);
        self.changed.notify_all();
    }

    pub fn get(&self, id: u64) -> Option<Value> {
        self.by_id.lock().unwrap().get(&id).cloned()
    }

    /// Wait until job `id` is past `after` (its version) or `timeout` ends;
    /// the newest snapshot known then.
    pub fn wait(&self, id: u64, after: u64, timeout: Duration) -> Option<Value> {
        let end = Instant::now() + timeout;
        let mut m = self.by_id.lock().unwrap();
        loop {
            if let Some(j) = m.get(&id) {
                if version(j) > after {
                    return Some(j.clone());
                }
            }
            let left = end.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return m.get(&id).cloned();
            }
            m = self.changed.wait_timeout(m, left).unwrap().0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Arc;

    #[test]
    fn jobs_keep_the_newest_and_wake_waiters() {
        let jobs = Arc::new(Jobs::default());
        jobs.update(&json!({ "id": 1, "version": 3, "status": "running" }));
        jobs.update(&json!({ "id": 1, "version": 2, "status": "old" }));
        assert_eq!(jobs.get(1).unwrap()["status"], "running");
        let j2 = jobs.clone();
        let t = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(100));
            j2.update(&json!({ "id": 1, "version": 4, "status": "done" }));
        });
        let start = Instant::now();
        let j = jobs.wait(1, 3, Duration::from_secs(5)).unwrap();
        assert_eq!(j["status"], "done");
        assert!(start.elapsed() < Duration::from_secs(2));
        t.join().unwrap();
        // Nothing newer: the wait ends with what is known.
        let j = jobs.wait(1, 4, Duration::from_millis(50)).unwrap();
        assert_eq!(j["version"], 4);
        assert!(jobs.wait(9, 0, Duration::from_millis(10)).is_none());
    }
}
