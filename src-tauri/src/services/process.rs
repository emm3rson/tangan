use std::ffi::OsStr;
use std::process::Command;
use std::sync::{Mutex, MutexGuard};

/// Windows `CREATE_NO_WINDOW`: keeps bundled console tools (qpdf, FFmpeg,
/// ffprobe) from flashing a console window in the GUI app.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Builds a `Command` for a bundled engine without a visible console window.
pub fn command(program: impl AsRef<OsStr>) -> Command {
  #[allow(unused_mut)]
  let mut command = Command::new(program);
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    command.creation_flags(CREATE_NO_WINDOW);
  }
  command
}

/// Locks a mutex, recovering the guard if a panicking thread poisoned it.
/// Used for progress/job bookkeeping, which holds no invariants worth aborting for.
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
  mutex
    .lock()
    .unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
  use std::sync::{Arc, Mutex};

  use super::lock;

  #[test]
  fn lock_recovers_from_poisoned_mutex() {
    let mutex = Arc::new(Mutex::new(1));
    let clone = Arc::clone(&mutex);
    let _ = std::thread::spawn(move || {
      let _guard = clone.lock().unwrap();
      panic!("poison the mutex");
    })
    .join();
    assert!(mutex.is_poisoned());
    assert_eq!(*lock(&mutex), 1);
  }
}
