/** An expected failure whose message is safe to show to the client. */
export class ChatError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "ChatError";
  }
}

export class NotFoundError extends ChatError {
  constructor(message: string) {
    super(message, 404);
  }
}
