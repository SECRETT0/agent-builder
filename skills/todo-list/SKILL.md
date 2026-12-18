---
name: todo-list
description: Keep a simple to-do list in todo.md in the sandbox folder to add, complete, remove and list tasks, with optional due dates. Use when the user asks to add a task, mark something done, or see what's on their list.
---

# To-do list

The list lives in `todo.md` in the allowed directory. Read `templates/todo.md` with `read_skill_file` for the format if the file doesn't exist yet.

## Every time
1. Read `todo.md` with `read_text_file`. If it doesn't exist, start from the template.
2. Make only the change the user asked for:
   - Add: append `- [ ] task (due yyyy-mm-dd)` under "Open". Leave out the date if none was given.
   - Done: change `[ ]` to `[x]` and move the line under "Done". Match the task by its words; if two tasks match, ask which one.
   - Remove: delete the line only if the user said remove or delete.
3. Write the whole file back with `write_file` (the user approves it in chat).
4. Reply with the open tasks, overdue ones first, and one line saying what changed.

To only list tasks, read the file and answer. Don't write anything.

Never rewrite or reorder tasks the user didn't mention. If a write is denied, say that nothing was changed.
