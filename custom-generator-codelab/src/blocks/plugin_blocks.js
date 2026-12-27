/**
 * The colour and multiline text blocks are no longer part of Blockly itself;
 * since version 11 they are provided by separate plugins. Installing them here
 * keeps the block types that existing projects and the toolbox rely on
 * (colour_picker, colour_random, colour_rgb, colour_blend, text_multiline).
 *
 * The Java generators for them live in src/generators/javascript.
 */
import { installAllBlocks as installColourBlocks } from '@blockly/field-colour';
import { installAllBlocks as installMultilineTextBlocks } from '@blockly/field-multilineinput';

installColourBlocks();
installMultilineTextBlocks();
