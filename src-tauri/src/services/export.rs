use std::io::{self, Write};
use std::path::{Path, PathBuf};

use tempfile::{Builder, NamedTempFile, TempPath};

use crate::errors::ProcessingError;

pub fn ensure_output_dir(dir: &Path) -> Result<(), ProcessingError> {
  if !dir.is_dir() {
    return Err(ProcessingError::output_unavailable(format!(
      "Export directory is not available: {}",
      dir.display()
    )));
  }
  Ok(())
}

/// Reserves an extension-bearing output path and closes the file handle so a
/// native engine can open it. Dropping the path cleans up uncommitted output.
pub fn stage_output(dir: &Path, ext: &str) -> Result<TempPath, ProcessingError> {
  create_staged_file(dir, ext).map(NamedTempFile::into_temp_path)
}

fn create_staged_file(dir: &Path, ext: &str) -> Result<NamedTempFile, ProcessingError> {
  Builder::new()
    .prefix(".tangan.part-")
    .suffix(&format!(".{ext}"))
    .tempfile_in(dir)
    .map_err(|error| map_write_error(dir, error))
}

pub fn write_output(
  dir: &Path,
  source: &Path,
  ext: &str,
  suffix: Option<&str>,
  bytes: &[u8],
) -> Result<PathBuf, ProcessingError> {
  let mut staged = create_staged_file(dir, ext)?;
  staged
    .write_all(bytes)
    .map_err(|error| map_write_error(staged.path(), error))?;
  commit_output(staged.into_temp_path(), dir, source, ext, suffix)
}

/// Commits the completed output under its first available name. If another
/// export claims that name concurrently, retry with the next numbered suffix.
pub fn commit_output(
  mut staged: TempPath,
  dir: &Path,
  source: &Path,
  ext: &str,
  suffix: Option<&str>,
) -> Result<PathBuf, ProcessingError> {
  let stem = source
    .file_stem()
    .ok_or_else(|| {
      ProcessingError::processing_failed(format!(
        "Could not determine file name for {}",
        source.display()
      ))
    })?
    .to_string_lossy();
  let stem = format!("{stem}{}", suffix.unwrap_or(""));

  for index in 1.. {
    let name = if index == 1 {
      format!("{stem}.{ext}")
    } else {
      format!("{stem}-{index}.{ext}")
    };
    let candidate = dir.join(name);
    if candidate == source || candidate.symlink_metadata().is_ok() {
      continue;
    }
    match staged.persist_noclobber(&candidate) {
      Ok(()) => return Ok(candidate),
      Err(error)
        if error.error.kind() == io::ErrorKind::AlreadyExists
          || candidate.symlink_metadata().is_ok() =>
      {
        staged = error.path;
      }
      Err(error) => return Err(map_write_error(&candidate, error.error)),
    }
  }
  unreachable!("output suffixes are sequential")
}

/// Writes a fixed-name asset inside a freshly created pack directory.
pub fn write_pack_asset(path: &Path, bytes: &[u8]) -> Result<(), ProcessingError> {
  let mut file = std::fs::OpenOptions::new()
    .write(true)
    .create_new(true)
    .open(path)
    .map_err(|error| map_write_error(path, error))?;
  if let Err(error) = file.write_all(bytes) {
    drop(file);
    let _ = std::fs::remove_file(path);
    return Err(map_write_error(path, error));
  }
  Ok(())
}

fn map_write_error(path: &Path, error: io::Error) -> ProcessingError {
  if error.kind() == io::ErrorKind::PermissionDenied {
    ProcessingError::permission_denied(format!(
      "Permission denied writing '{}': {error}",
      path.display()
    ))
  } else {
    ProcessingError::write_failed(format!(
      "Could not write output file '{}': {error}",
      path.display()
    ))
  }
}

/// Creates a fresh numbered pack directory under an existing export folder.
pub fn create_pack_dir(dir: &Path, name: &str) -> Result<PathBuf, ProcessingError> {
  for index in 1.. {
    let path = if index == 1 {
      dir.join(name)
    } else {
      dir.join(format!("{name}-{index}"))
    };
    match std::fs::create_dir(&path) {
      Ok(()) => return Ok(path),
      Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
      Err(error) if error.kind() == io::ErrorKind::PermissionDenied => {
        return Err(ProcessingError::permission_denied(format!(
          "Permission denied creating directory '{}': {error}",
          path.display()
        )));
      }
      Err(error) => {
        return Err(ProcessingError::output_unavailable(format!(
          "Could not create directory '{}': {error}",
          path.display()
        )));
      }
    }
  }
  unreachable!("pack suffixes are sequential")
}

#[cfg(test)]
mod tests {
  use std::path::Path;
  use std::sync::Barrier;

  use super::*;

  #[test]
  fn ensure_output_dir_rejects_missing_paths_and_files() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("does-not-exist");
    let file = dir.path().join("photo.png");
    std::fs::write(&file, b"x").unwrap();

    for path in [&missing, &file] {
      let err = ensure_output_dir(path).unwrap_err();
      assert!(matches!(err, ProcessingError::OutputUnavailable { .. }));
    }
  }

  #[test]
  fn same_dir_same_extension_never_overwrites_source() {
    let dir = tempfile::tempdir().unwrap();
    let source = dir.path().join("photo.png");
    std::fs::write(&source, b"original").unwrap();
    let output = write_output(dir.path(), &source, "png", None, b"converted").unwrap();

    assert_eq!(output, dir.path().join("photo-2.png"));
    assert_eq!(std::fs::read(&source).unwrap(), b"original");
    assert_eq!(std::fs::read(output).unwrap(), b"converted");
  }

  #[test]
  fn concurrent_same_stem_outputs_keep_each_files_contents() {
    let dir = tempfile::tempdir().unwrap();
    let output_dir = dir.path();
    let existing = output_dir.join("photo-compressed.jpg");
    std::fs::write(&existing, b"existing").unwrap();
    let first = stage_output(output_dir, "jpg").unwrap();
    let second = stage_output(output_dir, "jpg").unwrap();
    std::fs::write(&first, b"first").unwrap();
    std::fs::write(&second, b"other").unwrap();
    let barrier = Barrier::new(2);

    let commit = |staged| {
      barrier.wait();
      commit_output(
        staged,
        output_dir,
        Path::new("photo.jpeg"),
        "jpg",
        Some("-compressed"),
      )
      .unwrap()
    };
    let output = std::thread::scope(|scope| {
      let first = scope.spawn(|| commit(first));
      let second = scope.spawn(|| commit(second));
      [first.join().unwrap(), second.join().unwrap()]
    });
    assert_eq!(std::fs::read(&output[0]).unwrap(), b"first");
    assert_eq!(std::fs::read(&output[1]).unwrap(), b"other");
    let mut sorted = output;
    sorted.sort();
    assert_eq!(
      sorted,
      ["photo-compressed-2.jpg", "photo-compressed-3.jpg"].map(|name| output_dir.join(name))
    );
    assert_eq!(std::fs::read(existing).unwrap(), b"existing");
    assert_eq!(std::fs::read_dir(output_dir).unwrap().count(), 3);
  }

  #[test]
  fn uncommitted_staged_outputs_are_removed_on_drop() {
    let dir = tempfile::tempdir().unwrap();
    let first = stage_output(dir.path(), "mp4").unwrap();
    let second = stage_output(dir.path(), "mp4").unwrap();

    assert_ne!(first.as_os_str(), second.as_os_str());
    assert_eq!(first.extension().unwrap(), "mp4");
    assert!(first.is_file());
    drop(first);
    drop(second);

    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
  }

  #[test]
  fn pack_directories_skip_existing_files_and_directories() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("web-pack"), b"existing").unwrap();
    let first = create_pack_dir(dir.path(), "web-pack").unwrap();
    let second = create_pack_dir(dir.path(), "web-pack").unwrap();
    assert_eq!(first, dir.path().join("web-pack-2"));
    assert_eq!(second, dir.path().join("web-pack-3"));
  }
}
