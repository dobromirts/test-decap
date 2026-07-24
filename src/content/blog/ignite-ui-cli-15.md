---
title: "Ignite UI CLI 15 - MCP Server, ai-config & Blazor Scaffolding"
description: >-
  Ignite UI CLI 15 (releases 15.0.0 through 15.4.1) turns the CLI into the setup
  layer of the Ignite UI AI-assisted development toolchain. Highlights: the
  Ignite UI CLI MCP server with documentation and API lookup for AI assistants
  across Angular, React, Web Components, and Blazor; the ai-config command for
  one-command Agent Skills and MCP configuration; Blazor project scaffolding via
  dotnet new igb-blazor; and modernized Angular templates on signals and Angular
  22. CLI 15.0.0 removes the legacy igx-ts-legacy, ig-ts, and igr-es6 project
  types.
publishDate: 2026-06-26
draft: false
author: Infragistics
heroImage: https://static.infragistics.com/marketing/Website/blogs/infragistics-blog-icon.svg
section: Ignite UI CLI
tags:
  - cli
  - mcp
  - agent-skills
  - ai-assisted-development
  - angular
  - react
  - web-components
  - blazor
  - scaffolding
seo:
  title: Ignite UI CLI 15 - MCP Server, ai-config & Blazor Scaffolding
  description: >-
    Ignite UI CLI 15 ships the Ignite UI CLI MCP server, the ai-config command,
    and Blazor project scaffolding. See what's new in 15.0-15.4 and how to
    upgrade.
  noindex: false
---
Ignite UI CLI 15 is now available, covering feature releases 15.0.0 (April 2026) through 15.4.1 (June 2026). This release line turns the CLI into the setup layer of the Ignite UI AI-assisted development toolchain, alongside the broader [Infragistics Ultimate 26.1 release](https://www.infragistics.com/blogs/whats-new-in-infragistics-ultimate-26-1).

**What's new in Ignite UI CLI 15**

- **Ignite UI CLI MCP server** - documentation search, API reference lookup, and project setup tools for AI coding assistants across Angular, React, Web Components, and Blazor
- **ai-config command** - one command copies Agent Skills and writes MCP server configuration into your project
- **Blazor project scaffolding** - scaffold Blazor Web Apps with `dotnet new igb-blazor`, with bootstrap, material, fluent, and indigo themes (15.4.0)
- **Modernized templates** - Angular templates rewritten on signals, `inject()`, and built-in control flow; updated to Angular 22; new side-nav-mini template

⚠️ Breaking changes in 15.0.0: legacy project types removed (see below)
📦 `npm install -g igniteui-cli@15.4.1`
📄 [Full changelog](https://github.com/IgniteUI/igniteui-cli/releases)

---

## Ignite UI CLI MCP Server

CLI 15.0.0 introduces the Ignite UI CLI MCP server, a Model Context Protocol server that gives AI coding assistants grounded access to Ignite UI documentation and API reference. It exposes six tools - `list_components`, `get_doc`, `search_docs`, `get_api_reference`, `search_api`, and `get_project_setup_guide` - and runs in two modes: Remote (live docs backend) or Local (bundled SQLite database with full-text search).

The server exists to close a measured gap. In the paired benchmark study, assistants without Ignite UI tooling ignored the library entirely in three of seven scenarios (0/5 library compliance) while the grounded runs scored 5/5 - the full data is in the [empirical study of MCP and Agent Skills benefits](https://www.infragistics.com/blogs/empirical-study-of-mcp-and-agent-skills-benefits), and the mechanism behind the failure mode is explained in [why Ignite UI AI tooling produces better results](https://www.infragistics.com/blogs/why-ignite-ui-ai-tooling-produces-better-results).

The server matured across the release line: official Blazor documentation and API support arrived in 15.2.0, `get_api_reference` gained member-level lookup via a `member` parameter in 15.2.2, and API links inside MCP-served docs now resolve through the tool instead of external HTML pages. The server has been listed on registry.modelcontextprotocol.io since 15.1.0.

```shell
# Launch the Ignite UI CLI MCP server
npx -y igniteui-cli mcp

# Or, with the CLI installed globally
ig mcp
```

---

## One-Command AI Configuration

The `ai-config` command (15.1.0) configures AI assistance for an existing project in one command: it copies Agent Skills from the installed Ignite UI package and writes CLI MCP and Theming MCP server entries to `.vscode/mcp.json`. The servers are configured, not started - you start each one in your AI client, with Claude Code as the exception (it starts servers automatically on first tool invocation).

15.2.0 extends `ai-config` to Blazor projects and adds a `--framework` / `-f` option; when omitted, the framework is auto-detected from `package.json`, `.csproj`, or project configuration. During project creation, the `--agents` and `--assistants` options apply the same configuration, and the Angular schematics run a dedicated `ai-config` step during `ng new`. Supported clients include VS Code with GitHub Copilot, Cursor, Claude Desktop, Claude Code, and JetBrains AI Assistant.

```shell
# Configure Agent Skills + MCP servers in an existing project
npx igniteui-cli ai-config

# Specify the framework explicitly (Blazor supported since 15.2.0)
npx igniteui-cli ai-config --framework blazor
```

[Explore the AI-assisted development toolchain ->](https://www.infragistics.com/ai-assisted-app-development)

---

## Blazor Project Scaffolding and Angular 22

CLI 15.4.0 adds Blazor project creation to the `new` command, with hosting and variant options, and introduces the EmptyIgbProject template for scaffolding Blazor Web Apps directly from the .NET CLI. The template supports the bootstrap, material, fluent, and indigo themes.

```shell
# Scaffold a Blazor Web App with the EmptyIgbProject template
dotnet new igb-blazor
```

The same release updates `igniteui-angular` and `@angular/core` to ~22.0.0 across CLI templates and schematics, so new Angular scaffolds land on Angular 22. For what shipped in the Blazor components themselves, see the [Ignite UI for Blazor 26.1 release blog](https://www.infragistics.com/blogs/ignite-ui-for-blazor-26-1).

---

## Modernized Project Templates

CLI 15.0.0 rewrites all 34 Angular template files to current Angular patterns: signal-based `viewChild()` and `output()`, `inject()` instead of constructor injection, built-in `@if` / `@for` / `@switch` control flow, and standalone components with provider functions. Karma/Jasmine is replaced with Vitest and Playwright for testing.

Every scaffolded project is AI-ready out of the box: `AGENTS.md` and `CLAUDE.md` guideline files, a pre-wired `.vscode/mcp.json`, and Agent Skills copied from the installed package. React gains 30 component templates to match Web Components coverage (15.0.0), and 15.3.0 adds a side-nav-mini template - a compact navigation that collapses to icon-only mode - for Angular, React, and Web Components.

---

## More in These Releases

- Grid component type selection for React (tree, hierarchical, pivot) during project creation (15.4.0)
- Improved `ai-config` output: reports how the framework was detected and which Agent Skills source (package and version) is used (15.2.2)
- Template package references updated to `igniteui-angular` ~21.2.5, `igniteui-react` ~19.7.0, `igniteui-webcomponents` ~7.2.0 (15.2.2)
- Cleaner CLI error handling: command validation errors and unknown commands print help instead of stack traces
- `ng add igniteui-angular` fix: default fonts, Material icons, and `provideAnimations` correctly added (15.4.1)

---

## Breaking Changes & Migration

**Legacy project types removed (15.0.0)**
Affected: `igx-ts-legacy` (Angular NgModules), `ig-ts` (Angular wrappers), `igr-es6` (React ES6 wrappers)
What changed: these project types are no longer available for scaffolding -> use `igx-ts` for Angular and `igr-ts` for React
Migration: no action for existing projects - the removal affects new scaffolding only
[View the 15.0.0 release notes ->](https://github.com/IgniteUI/igniteui-cli/releases/tag/15.0.0)

**Default framework changed (15.0.0)**
Affected: the step-by-step interactive guide
What changed: the default framework is now Angular instead of jQuery
Migration: select your framework explicitly if you rely on the previous default

---

## Install Ignite UI CLI 15

```shell
# Install globally
npm install -g igniteui-cli@15.4.1

# Or run on demand without installing
npx igniteui-cli@15.4.1 --help
```

[![igniteui-cli on npm](https://img.shields.io/npm/v/igniteui-cli.svg)](https://www.npmjs.com/package/igniteui-cli)

---

## Get Started with Ignite UI CLI 15

Scaffold a project, run `ai-config`, and start the MCP server in your AI client to work against grounded Ignite UI documentation.

[Get Started ->](https://www.infragistics.com/ai-assisted-app-development) · [Full Release Notes](https://github.com/IgniteUI/igniteui-cli/releases) · [Join the Discussion](https://github.com/IgniteUI/igniteui-cli/issues)
