import type { RuleMeta } from '@clear-a11y/core';
import { codeCopyBlockedRule } from './code-copy-blocked.js';
import { usernameAutocompleteOffRule } from './username-autocomplete-off.js';
import { passwordFieldNonstandardRule } from './password-field-nonstandard.js';
import { splitCodePasteRule } from './split-code-paste.js';
import { partialPasswordRule } from './partial-password.js';
import { captchaSignInRule } from './captcha-sign-in.js';
import { captchaProviderRule } from './captcha-provider.js';
import { captchaNoAlternativeRule } from './captcha-no-alternative.js';
import { captchaAltAnswerRule } from './captcha-alt-answer.js';
import { captchaPurposeMissingRule } from './captcha-purpose-missing.js';
import { timedMessageNotAnnouncedRule } from './timed-message-not-announced.js';
import { sensoryReferenceRule } from './sensory-reference.js';
import { templateTextLeftRule } from './template-text-left.js';
import { nameInstructionsRule } from './name-instructions.js';
import { imageOfTextRule } from './image-of-text.js';
import { mixedDirectionTextRule } from './mixed-direction-text.js';
import { contentOutOfContainerRule } from './content-out-of-container.js';
import { iconFontNoNameRule } from './icon-font-no-name.js';
import { canvasNoAlternativeRule } from './canvas-no-alternative.js';
import { svgNoNameRule } from './svg-no-name.js';
import { backgroundImageContentRule } from './background-image-content.js';
import { imageHiddenInformativeRule } from './image-hidden-informative.js';
import { statusMessagePolitenessRule } from './status-message-politeness.js';
import { autocompleteConflictRule } from './autocomplete-conflict.js';
import { layoutTableReadingOrderRule } from './layout-table-reading-order.js';
import { whitespaceLayoutRule } from './whitespace-layout.js';
import { spacedLettersRule } from './spaced-letters.js';
import { statusMessagePartialRule } from './status-message-partial.js';
import { autocompleteWrongPurposeRule } from './autocomplete-wrong-purpose.js';
import { linkSameNameDifferentDestinationRule } from './link-same-name-different-destination.js';
import { linkPurposeUnclearRule } from './link-purpose-unclear.js';
import { pageTitleSiteNameOnlyRule } from './page-title-site-name-only.js';
import { pageTitleMultipleRule } from './page-title-multiple.js';
import { pageTitleDefaultRule } from './page-title-default.js';
import { fieldNoLabelRule } from './field-no-label.js';
import { requiredCueMissingRule } from './required-cue-missing.js';
import { requiredNotExposedRule } from './required-not-exposed.js';
import { groupNotLabelledRule } from './group-not-labelled.js';
import { messageDisappearsTooQuicklyRule } from './message-disappears-too-quickly.js';
import { partLanguageMismatchRule } from './part-language-mismatch.js';
import { pageLanguageMismatchRule } from './page-language-mismatch.js';
import { frameLanguageMissingRule } from './frame-language-missing.js';
import { cssGeneratedContentRule } from './css-generated-content.js';
import { hintNotAssociatedRule } from './hint-not-associated.js';
import { tableHeaderNotMarkedRule } from './table-header-not-marked.js';
import { fakeListRule } from './fake-list.js';
import { fakeHeadingRule } from './fake-heading.js';
import { announcementOrderRule } from './announcement-order.js';
import { announcementRedundantRule } from './announcement-redundant.js';
import { landmarkNavigationRule } from './landmark-navigation.js';
import { headingOutlineRule } from './heading-outline.js';
import { readingOrderRule } from './reading-order.js';
import { dragWithoutAlternativeRule } from './drag-without-alternative.js';
import { motionActuationRule } from './motion-actuation.js';
import { pointerDownActionRule } from './pointer-down-action.js';
import { characterKeyShortcutRule } from './character-key-shortcut.js';
import { authPasteBlockedRule } from './auth-paste-blocked.js';
import { autocompleteMissingRule } from './autocomplete-missing.js';
import { audioAutoplayNoControlRule } from './audio-autoplay-no-control.js';
import { mediaAlternativeMissingRule } from './media-alternative-missing.js';
import { mediaCaptionsMissingRule } from './media-captions-missing.js';
import { linkTextGenericRule } from './link-text-generic.js';
import { altTextSuspiciousRule } from './alt-text-suspicious.js';
import { errorNotIdentifiedRule } from './error-not-identified.js';
import { errorNotAssociatedRule } from './error-not-associated.js';
import { errorNotAnnouncedRule } from './error-not-announced.js';
import { liveRegionInsertedWithContentRule } from './live-region-inserted-with-content.js';
import { statusMessageNotAnnouncedRule } from './status-message-not-announced.js';
import { labelInNameRule } from './label-in-name.js';
import { placeholderOnlyLabelRule } from './placeholder-only-label.js';
import { roleMissingRule } from './role-missing.js';
import { stateMissingRule } from './state-missing.js';
import { expandedStateMissingRule } from './expanded-state-missing.js';
import { rowHeaderNotMarkedRule } from './row-header-not-marked.js';
import { tableHeaderEmptyRule } from './table-header-empty.js';
import { tableHeaderNestedTableRule } from './table-header-nested-table.js';
import { columnHeaderNoCellsRule } from './column-header-no-cells.js';
import { layoutTableHeaderMarkupRule } from './layout-table-header-markup.js';
import { altTextInstructionsRule } from './alt-text-instructions.js';
import { complexImageNoLongDescriptionRule } from './complex-image-no-long-description.js';
import { labelDuplicateRule } from './label-duplicate.js';
import { labelNoTextRule } from './label-no-text.js';
import { labelPurposeMismatchRule } from './label-purpose-mismatch.js';
import { toggleStateNotUpdatedRule } from './toggle-state-not-updated.js';
import { toggleStateMissingRule } from './toggle-state-missing.js';
import { nameNotUpdatedRule } from './name-not-updated.js';

// `nx g @clear-a11y/workspace-plugin:rule` adds imports above and entries below.
export const rules: RuleMeta[] = [
  codeCopyBlockedRule,
  usernameAutocompleteOffRule,
  passwordFieldNonstandardRule,
  splitCodePasteRule,
  partialPasswordRule,
  captchaSignInRule,
  captchaProviderRule,
  captchaNoAlternativeRule,
  captchaAltAnswerRule,
  captchaPurposeMissingRule,
  timedMessageNotAnnouncedRule,
  sensoryReferenceRule,
  templateTextLeftRule,
  nameInstructionsRule,
  imageOfTextRule,
  mixedDirectionTextRule,
  contentOutOfContainerRule,
  iconFontNoNameRule,
  canvasNoAlternativeRule,
  svgNoNameRule,
  backgroundImageContentRule,
  imageHiddenInformativeRule,
  statusMessagePolitenessRule,
  autocompleteConflictRule,
  layoutTableReadingOrderRule,
  whitespaceLayoutRule,
  spacedLettersRule,
  statusMessagePartialRule,
  autocompleteWrongPurposeRule,
  linkSameNameDifferentDestinationRule,
  linkPurposeUnclearRule,
  pageTitleSiteNameOnlyRule,
  pageTitleMultipleRule,
  pageTitleDefaultRule,
  fieldNoLabelRule,
  requiredCueMissingRule,
  requiredNotExposedRule,
  groupNotLabelledRule,
  messageDisappearsTooQuicklyRule,
  partLanguageMismatchRule,
  pageLanguageMismatchRule,
  frameLanguageMissingRule,
  cssGeneratedContentRule,
  hintNotAssociatedRule,
  tableHeaderNotMarkedRule,
  fakeListRule,
  fakeHeadingRule,
  announcementOrderRule,
  announcementRedundantRule,
  landmarkNavigationRule,
  headingOutlineRule,
  readingOrderRule,
  dragWithoutAlternativeRule,
  motionActuationRule,
  pointerDownActionRule,
  characterKeyShortcutRule,
  authPasteBlockedRule,
  autocompleteMissingRule,
  audioAutoplayNoControlRule,
  mediaAlternativeMissingRule,
  mediaCaptionsMissingRule,
  linkTextGenericRule,
  altTextSuspiciousRule,
  errorNotIdentifiedRule,
  errorNotAssociatedRule,
  errorNotAnnouncedRule,
  liveRegionInsertedWithContentRule,
  statusMessageNotAnnouncedRule,
  labelInNameRule,
  placeholderOnlyLabelRule,
  roleMissingRule,
  stateMissingRule,
  expandedStateMissingRule,
  rowHeaderNotMarkedRule,
  tableHeaderEmptyRule,
  tableHeaderNestedTableRule,
  columnHeaderNoCellsRule,
  layoutTableHeaderMarkupRule,
  altTextInstructionsRule,
  complexImageNoLongDescriptionRule,
  labelDuplicateRule,
  labelNoTextRule,
  labelPurposeMismatchRule,
  toggleStateNotUpdatedRule,
  toggleStateMissingRule,
  nameNotUpdatedRule,
];
