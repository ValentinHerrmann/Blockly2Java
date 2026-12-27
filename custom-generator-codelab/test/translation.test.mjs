// Native Node.js test runner using built-in node:test framework and JSDOM.
// Treats this file as an ES module due to the .mjs extension.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize JSDOM environment to mock browser APIs required by Blockly and generators
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
  url: 'http://localhost/'
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.XMLSerializer = dom.window.XMLSerializer;
globalThis.DOMParser = dom.window.DOMParser;
globalThis.sessionStorage = dom.window.sessionStorage;
globalThis.localStorage = dom.window.localStorage;
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  writable: true,
  configurable: true
});

// Import standard Blockly blocks
import 'blockly/blocks';

import * as Blockly from 'blockly/core';
import * as deLocale from 'blockly/msg/de';
Blockly.setLocale(deLocale);

// Import custom blocks to register them
import '../src/blocks/plugin_blocks.js';
import '../src/blocks/constructor.js';
import '../src/blocks/java_method_blocks.js';
import '../src/blocks/java_object_call_blocks.js';
import '../src/blocks/java_graphics_blocks.js';
import '../src/blocks/text.js';
import '../src/blocks/custom_loops.js';
import '../src/blocks/arrays.js';
import '../src/blocks/lists.js';
import { javaGenerator, setClassName, setExtendsClass } from '../src/generators/java.js';
import { CodeTransformer } from '../src/utils/CodeTransformer.js';
import { toolbox } from '../src/toolbox.js';

describe('Blockly to Java Translation Tests', () => {
  const fixturesDir = path.resolve(__dirname, 'fixtures');

  if (!fs.existsSync(fixturesDir)) {
    throw new Error(`Fixtures directory not found at: ${fixturesDir}`);
  }

  function runTestCase(className, jsonPath, javaPath) {
    // Check that fixture files exist before attempting to read them.
    if (!fs.existsSync(jsonPath)) {
      assert.fail(
        `Missing fixture file: ${jsonPath}\n` +
        `  Class: ${className}\n` +
        `  Did you mean to create the directory "test/fixtures/${className}/" with a "${path.basename(jsonPath)}" file?`
      );
    }
    if (!fs.existsSync(javaPath)) {
      assert.fail(
        `Missing fixture file: ${javaPath}\n` +
        `  Class: ${className}\n` +
        `  Did you mean to create the directory "test/fixtures/${className}/" with a "${path.basename(javaPath)}" file?`
      );
    }

    const workspaceJson = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
    const expectedJava = fs.readFileSync(javaPath, 'utf-8');

    // Reset state for each test case
    setClassName(className);
    setExtendsClass('');

    const workspace = new Blockly.Workspace();
    Blockly.common.setMainWorkspace(workspace);
    try {
      Blockly.serialization.workspaces.load(workspaceJson, workspace);
      const rawCode = javaGenerator.workspaceToCode(workspace);
      const generatedCode = CodeTransformer.transformCode(rawCode);

      // Compare outputs normalizing line endings and trimming
      const normalize = str => str.replace(/\r\n/g, '\n').trim();
      const normGenerated = normalize(generatedCode);
      const normExpected = normalize(expectedJava);
      assert.strictEqual(
        normGenerated,
        normExpected,
        `Generated code does not match expected output.\n\nACTUAL:\n${normGenerated}\n\nEXPECTED:\n${normExpected}`
      );
    } finally {
      workspace.dispose();
    }
  }

  describe('Project: empty_main', () => {
    it('should translate empty_main/test_main correctly to Java', () => {
      runTestCase('test_main', path.join(fixturesDir, 'empty_main', 'test_main.json'), path.join(fixturesDir, 'empty_main', 'test_main.java'));
    });
  });

  describe('Project: twoclass_mtdctr_params', () => {
    it('should translate twoclass_mtdctr_params/Main correctly to Java', () => {
      runTestCase('Main', path.join(fixturesDir, 'twoclass_mtdctr_params', 'Main.json'), path.join(fixturesDir, 'twoclass_mtdctr_params', 'Main.java'));
    });

    it('should translate twoclass_mtdctr_params/Test correctly to Java', () => {
      runTestCase('Test', path.join(fixturesDir, 'twoclass_mtdctr_params', 'Test.json'), path.join(fixturesDir, 'twoclass_mtdctr_params', 'Test.java'));
    });
  });

  describe('Project: twomethod_parameters', () => {
    it('should translate twomethod_parameters/Main correctly to Java', () => {
      runTestCase('Main', path.join(fixturesDir, 'twomethod_parameters', 'Main.json'), path.join(fixturesDir, 'twomethod_parameters', 'Main.java'));
    });
  });

  describe('Project: arrays', () => {
    it('should translate arrays/Main correctly to Java', () => {
      runTestCase('Main', path.join(fixturesDir, 'arrays', 'Main.json'), path.join(fixturesDir, 'arrays', 'Main.java'));
    });
  });

  describe('Project: arrays_types', () => {
    it('should translate arrays_types/Main correctly to Java', () => {
      runTestCase('Main', path.join(fixturesDir, 'arrays_types', 'Main.json'), path.join(fixturesDir, 'arrays_types', 'Main.java'));
    });
  });
});

// Catches Blockly upgrades that remove a block type or an API that one of our
// blocks or generators depends on.
describe('Toolbox blocks', () => {
  const collectBlocks = (contents) => contents.flatMap(item => [
    ...(item.kind === 'block' ? [item] : []),
    ...collectBlocks(item.contents ?? []),
  ]);
  const definitions = collectBlocks(toolbox.contents);
  const extraDefinitions = [
    { type: 'text_multiline', fields: { TEXT: 'a\nb' } },
    { type: 'procedures_defnoreturn', fields: { NAME: 'f' }, extraState: { params: [{ name: 'a', id: 'a1' }] } },
    { type: 'procedures_callnoreturn', extraState: { name: 'f', params: ['a'] } },
  ];

  for (const [index, definition] of [...definitions, ...extraDefinitions].entries()) {
    it(`should create, generate and reload ${definition.type} (#${index})`, () => {
      setClassName('Main');
      setExtendsClass('');
      const workspace = new Blockly.Workspace();
      Blockly.common.setMainWorkspace(workspace);
      try {
        const block = Blockly.serialization.blocks.append(structuredClone(definition), workspace);
        // Statements only produce code inside a method.
        if (block.previousConnection) {
          const method = Blockly.serialization.blocks.append(
            { type: 'java_method_noreturn', fields: { NAME: 'm' } }, workspace);
          method.getInput('STACK').connection.connect(block.previousConnection);
        }
        const code = javaGenerator.workspaceToCode(workspace);

        const saved = Blockly.serialization.workspaces.save(workspace);
        workspace.clear();
        Blockly.serialization.workspaces.load(saved, workspace);
        assert.strictEqual(javaGenerator.workspaceToCode(workspace), code);
      } finally {
        workspace.dispose();
      }
    });
  }
});
