export const studentIdProperty = {
  type: 'string',
  minLength: 1,
  maxLength: 20,
  description: 'Student id, e.g. "ST012". Get it from list_students. Can be left out when the user has only one student.',
};

export const nonBlankText = (maxLength, description) => ({
  type: 'string',
  minLength: 1,
  maxLength,
  pattern: '\\S',
  description,
});

export const objectSchema = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
