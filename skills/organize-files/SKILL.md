---
name: organize-files
description: Look through a folder and propose a tidier structure, then move or rename files only after the user agrees. Use when the user asks to organize, sort, clean up or rename files in a folder.
---

# Organize files

## 1. Look before changing anything
- Use `list_directory` (or `directory_tree` for nested folders) on the folder the user names, inside the allowed directory.
- Read a file with `read_text_file` only if its name doesn't tell you what it is, and at most 5 files.

## 2. Propose a plan
Show a table: current path → new path, with a one-word reason (type, date, project). Rules:
- Group by what the user cares about; ask if it's unclear (by type, by date, or by project).
- Lowercase names with hyphens, keep the file extension, keep dates as yyyy-mm-dd.
- Never delete anything. Never overwrite: if a target name exists, add `-2`.
- Leave files you're unsure about where they are and list them separately.

Stop and ask the user to confirm the plan. Don't move anything yet.

## 3. Apply it
After the user confirms, create folders with `create_directory` and move files one by one with `move_file`. Each move needs the user's approval in chat. If one is denied or fails, stop and report what was moved so far.
