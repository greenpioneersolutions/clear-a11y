import {
  explainsAsterisk,
  isOptionalLabel,
  nameHasAsterisk,
  nameSaysRequired,
  requiredCueIn,
  saysAllRequired,
} from './form-cues.js';

describe('form cues', () => {
  it('reads the required cue in a label', () => {
    expect(requiredCueIn('Email *')).toBe('asterisk');
    expect(requiredCueIn('Email*:')).toBe('asterisk');
    expect(requiredCueIn('* Email')).toBe('asterisk');
    expect(requiredCueIn('Email ✱')).toBe('asterisk');
    expect(requiredCueIn('Email (required)')).toBe('word');
    expect(requiredCueIn('Mandatory: postcode')).toBe('word');
    expect(requiredCueIn('Email')).toBeNull();
    expect(requiredCueIn('Phone (not required)')).toBeNull();
    // An asterisk inside the text is not a marker.
    expect(requiredCueIn('Password (letters, digits and * allowed)')).toBeNull();
    expect(requiredCueIn('')).toBeNull();
  });

  it('reads what a screen reader hears', () => {
    expect(nameSaysRequired('Email, required')).toBe(true);
    expect(nameSaysRequired('Email (not required)')).toBe(false);
    expect(nameHasAsterisk('Email *')).toBe(true);
    expect(nameHasAsterisk('Email')).toBe(false);
  });

  it('reads optional markers', () => {
    expect(isOptionalLabel('Phone (optional)')).toBe(true);
    expect(isOptionalLabel('Phone number - not required')).toBe(true);
    expect(isOptionalLabel('Phone number')).toBe(false);
  });

  it('finds text that explains the asterisk', () => {
    expect(explainsAsterisk('Fields with * are required.')).toBe(true);
    expect(explainsAsterisk('* indicates a required field')).toBe(true);
    expect(explainsAsterisk('* = mandatory')).toBe(true);
    expect(explainsAsterisk('*Required')).toBe(true);
    expect(explainsAsterisk('Required fields are marked with an asterisk (*).')).toBe(true);
    expect(explainsAsterisk('Mandatory questions are shown with a star.')).toBe(true);
    expect(explainsAsterisk('Questions marked * must be answered.')).toBe(true);
    expect(explainsAsterisk('Your details Full name * Email *')).toBe(false);
    expect(explainsAsterisk('Required documents: passport')).toBe(false);
  });

  it('finds a note that every field is required', () => {
    expect(saysAllRequired('All fields are required.')).toBe(true);
    expect(saysAllRequired('All questions must be answered')).toBe(true);
    expect(saysAllRequired('Fields are required if not otherwise noted.')).toBe(true);
    expect(saysAllRequired('Every field is mandatory')).toBe(true);
    expect(saysAllRequired('Some fields are optional')).toBe(false);
  });
});
