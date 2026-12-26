use std::collections::btree_map::Entry;
use std::collections::BTreeMap;
use std::sync::Mutex;

use super::process::lock;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum JobState {
  Running,
  CancelRequested,
}

/// Tracks cancelable batch jobs by id.
///
/// A cancel that arrives before the job registers (the command is still being
/// scheduled) is remembered, so `start` returns an already-canceled job
/// instead of silently dropping the request.
pub struct JobRegistry {
  jobs: Mutex<BTreeMap<String, JobState>>,
}

impl JobRegistry {
  pub const fn new() -> Self {
    Self {
      jobs: Mutex::new(BTreeMap::new()),
    }
  }

  /// Registers a job as running, keeping any cancel requested before start.
  /// The returned guard unregisters the job when dropped.
  pub fn start(&'static self, job_id: &str) -> JobGuard {
    self.register(job_id);
    JobGuard {
      registry: self,
      job_id: job_id.to_string(),
    }
  }

  pub fn register(&self, job_id: &str) {
    lock(&self.jobs)
      .entry(job_id.to_string())
      .or_insert(JobState::Running);
  }

  pub fn unregister(&self, job_id: &str) {
    lock(&self.jobs).remove(job_id);
  }

  /// Requests cancellation. Returns `false` only when the job is already
  /// canceling; an unknown job is recorded so a later `start` sees it.
  pub fn cancel(&self, job_id: &str) -> bool {
    match lock(&self.jobs).entry(job_id.to_string()) {
      Entry::Occupied(mut entry) => {
        if *entry.get() == JobState::Running {
          entry.insert(JobState::CancelRequested);
          true
        } else {
          false
        }
      }
      Entry::Vacant(entry) => {
        entry.insert(JobState::CancelRequested);
        true
      }
    }
  }

  pub fn is_cancel_requested(&self, job_id: &str) -> bool {
    lock(&self.jobs).get(job_id) == Some(&JobState::CancelRequested)
  }
}

pub struct JobGuard {
  registry: &'static JobRegistry,
  job_id: String,
}

impl Drop for JobGuard {
  fn drop(&mut self) {
    self.registry.unregister(&self.job_id);
  }
}

#[cfg(test)]
mod tests {
  use super::JobRegistry;

  static REGISTRY: JobRegistry = JobRegistry::new();

  #[test]
  fn cancel_flips_running_job_once() {
    let guard = REGISTRY.start("jobs-running");
    assert!(!REGISTRY.is_cancel_requested("jobs-running"));
    assert!(REGISTRY.cancel("jobs-running"));
    assert!(REGISTRY.is_cancel_requested("jobs-running"));
    assert!(!REGISTRY.cancel("jobs-running"), "already canceling");
    drop(guard);
    assert!(!REGISTRY.is_cancel_requested("jobs-running"));
  }

  #[test]
  fn cancel_before_start_is_not_dropped() {
    assert!(REGISTRY.cancel("jobs-early"));
    let _guard = REGISTRY.start("jobs-early");
    assert!(
      REGISTRY.is_cancel_requested("jobs-early"),
      "early cancel must survive registration"
    );
  }
}
