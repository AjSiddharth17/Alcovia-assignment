export const ErrorCode = Object.freeze({
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  INVALID_REQUEST: 'invalid_request',
  NEEDS_CLARIFICATION: 'needs_clarification',
});

const httpStatusByCode = {
  [ErrorCode.FORBIDDEN]: 403,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.INVALID_REQUEST]: 400,
  [ErrorCode.NEEDS_CLARIFICATION]: 422,
};

export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }

  get httpStatus() {
    return httpStatusByCode[this.code] ?? 400;
  }
}

export const forbidden = (message) => new ToolError(ErrorCode.FORBIDDEN, message);
export const notFound = (message) => new ToolError(ErrorCode.NOT_FOUND, message);
export const invalidRequest = (message) => new ToolError(ErrorCode.INVALID_REQUEST, message);
export const needsClarification = (message) => new ToolError(ErrorCode.NEEDS_CLARIFICATION, message);

export const success = (data) => ({ ok: true, data });
export const failure = (error) => ({ ok: false, error: { code: error.code, message: error.message } });
