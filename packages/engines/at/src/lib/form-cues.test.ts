import {
  explainsAsterisk,
  explainsColourCue,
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

  it('reads required and optional words in other languages (#200)', () => {
    expect(requiredCueIn('Vollständiger Name (Pflichtfeld)')).toBe('word');
    expect(requiredCueIn('E-Mail (erforderlich)')).toBe('word');
    expect(requiredCueIn('Nom (obligatoire)')).toBe('word');
    expect(requiredCueIn('Nombre (obligatorio)')).toBe('word');
    expect(requiredCueIn('Naam (verplicht)')).toBe('word');
    expect(requiredCueIn('Nome (obbligatorio)')).toBe('word');
    expect(requiredCueIn('Nome (Obrigatório)')).toBe('word');
    expect(requiredCueIn('Imię (wymagane)')).toBe('word');
    expect(nameSaysRequired('E-Mail-Adresse, Pflichtfeld')).toBe(true);
    expect(isOptionalLabel('Telefon (freiwillig)')).toBe(true);
    expect(isOptionalLabel('Téléphone (facultatif)')).toBe(true);
    expect(isOptionalLabel('Teléfono (opcional)')).toBe(true);
    expect(isOptionalLabel('Telefoon (optioneel)')).toBe(true);
    expect(isOptionalLabel('Telefono (facoltativo)')).toBe(true);
    expect(isOptionalLabel('Telefon (opcjonalne)')).toBe(true);
    // Whole words only: "nieobowiązkowe" (optional) is not the required word "obowiązkowe".
    expect(requiredCueIn('Telefon (nieobowiązkowe)')).toBeNull();
    expect(isOptionalLabel('Telefon (nieobowiązkowe)')).toBe(true);
    expect(requiredCueIn('Pflichtfeldnummer')).toBeNull();
    expect(requiredCueIn('Telefonnummer')).toBeNull();
  });

  it('reads a long label without slowing down', () => {
    const long = `${'a'.repeat(50_000)} obligatoire`;
    const start = Date.now();
    expect(requiredCueIn(long)).toBe('word');
    expect(isOptionalLabel(`${'é'.repeat(50_000)}`)).toBe(false);
    expect(Date.now() - start).toBeLessThan(1_000);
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

  it('reads notes that name the colour of required fields', () => {
    expect(explainsColourCue('Fields in red must be filled in.')).toBe(true);
    expect(explainsColourCue('Required fields are shown in red.')).toBe(true);
    expect(explainsColourCue('Red fields are mandatory')).toBe(true);
    expect(explainsColourCue('Rot markierte Felder müssen ausgefüllt werden.')).toBe(true);
    expect(explainsColourCue('Pflichtfelder sind rot markiert.')).toBe(true);
    expect(explainsColourCue('Les champs en rouge sont obligatoires.')).toBe(true);
    expect(explainsColourCue('Los campos en rojo son obligatorios.')).toBe(true);
    expect(explainsColourCue('Velden in het rood zijn verplicht.')).toBe(true);
  });

  it("doesn't read other text as a colour note", () => {
    // "required" ends in "red", and "Brot" holds "rot": whole words only.
    expect(explainsColourCue('All fields are required.')).toBe(false);
    expect(explainsColourCue('Frisches Brot ist erforderlich.')).toBe(false);
    expect(explainsColourCue('Choose a red or blue shirt. Your size is required.')).toBe(false);
    expect(explainsColourCue('Fields marked * are required')).toBe(false);
  });

  it('reads a long adversarial string in linear time', () => {
    const long = `red ${'a '.repeat(50_000)}`;
    const start = Date.now();
    expect(explainsColourCue(long)).toBe(false);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
