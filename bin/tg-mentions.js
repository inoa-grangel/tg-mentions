#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { AppContainer } from "#bootstrap/AppContainer.js";
import { parseCliArgs } from "#presentation/cli/CliArgs.js";
import { runCli } from "#presentation/cli/CliRunner.js";

const cliArgs = parseCliArgs(process.argv);
const container = new AppContainer();
const exitCode = await runCli(cliArgs, container);

process.exit(exitCode);
