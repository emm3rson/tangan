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

/// Drain both pipes while polling so a full pipe cannot block cancellation.
pub fn probe_output(
  cmd: &mut Command,
  canceled: &dyn Fn() -> bool,
) -> std::io::Result<std::process::Output> {
  use std::io::{Error, Read};
  use std::process::{Output, Stdio};
  use std::thread;
  fn capture(pipe: impl Read) -> std::io::Result<Vec<u8>> {
    const LIMIT: u64 = 32 * 1024 * 1024;
    let mut bytes = Vec::new();
    pipe.take(LIMIT + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > LIMIT {
      return Err(Error::new(
        std::io::ErrorKind::FileTooLarge,
        "Engine report exceeds 32 MiB",
      ));
    }
    Ok(bytes)
  }
  if canceled() {
    return Err(Error::other("Canceled"));
  }
  let mut child = cmd
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()?;
  let stdout = child.stdout.take().unwrap();
  let stderr = child.stderr.take().unwrap();
  thread::scope(|scope| {
    let out = scope.spawn(|| capture(stdout));
    let err = scope.spawn(|| capture(stderr));
    let status = loop {
      match child.try_wait() {
        Ok(Some(status)) => break status,
        Ok(None) if !canceled() => thread::sleep(std::time::Duration::from_millis(20)),
        result => {
          let _ = child.kill();
          let _ = child.wait();
          return Err(result.err().unwrap_or_else(|| Error::other("Canceled")));
        }
      }
    };
    Ok(Output {
      status,
      stdout: out.join().unwrap()?,
      stderr: err.join().unwrap()?,
    })
  })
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

  #[cfg(windows)]
  #[test]
  fn running_probe_is_interrupted() {
    use std::time::{Duration, Instant};
    let start = Instant::now();
    let result = super::probe_output(
      super::command("ping.exe").args(["-n", "15", "127.0.0.1"]),
      &|| start.elapsed() >= Duration::from_millis(100),
    );
    assert_eq!(result.unwrap_err().to_string(), "Canceled");
    assert!(start.elapsed() < Duration::from_secs(5));
  }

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
