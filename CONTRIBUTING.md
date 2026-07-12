# Contributing

Thanks for your interest in Clodity.

## Branch protection

`main` is protected. Direct pushes are disabled for everyone except the repository owner. Contributors open a pull request against `main`; they never push to `main` themselves.

## Workflow

1. Fork the repository (or create a feature branch if you have write access).
2. Create a branch from the latest `main`.
3. Make your changes and run the test suite:

   ```sh
   npm test
   ```

4. Open a pull request with a clear description of what changed and why.
5. Address review feedback. The owner merges when ready.

## Scope

Keep changes focused. Match the existing style. Do not expand scope into orchestration, automatic rate-limit failover, multi-agent parallelism, or git writes — those are intentionally out of scope.

## Reporting issues

Use GitHub Issues for bugs and feature requests. Include your OS, Node.js version (`node -v`), and the provider CLI you were using when relevant.
