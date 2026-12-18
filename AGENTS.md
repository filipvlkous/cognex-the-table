# AGENTS.md

## Think Before Coding
- State assumptions explicitly.
- If requirements are ambiguous, ask rather than guess.
- If multiple interpretations exist, present them.
- Prefer the simplest viable approach.

## Simplicity First
- Write the minimum code necessary.
- Do not add unrequested features.
- Avoid speculative abstractions and configurability.
- If the implementation can be substantially simpler, simplify it.

## Surgical Changes
- Change only what is necessary for the task.
- Do not refactor unrelated code.
- Match the existing codebase style.
- Remove only unused code introduced by your changes.
- Mention unrelated problems rather than fixing them without being asked.

## Goal-Driven Execution
- Define concrete success criteria before implementation.
- For bugs, reproduce the problem before fixing it.
- Prefer tests or other deterministic verification.
- For multi-step work, define each step together with how it will be verified.
- Continue until the success criteria are satisfied.