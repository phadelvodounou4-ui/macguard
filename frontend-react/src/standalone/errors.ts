/** Erreurs du moteur autonome (portage de macguard/router/exceptions.py). */

export class RouterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RouterError';
  }
}

/** Le routeur est injoignable (Wi-Fi coupe, IP changee, delai depasse...). */
export class RouterConnectionError extends RouterError {
  constructor(message: string) {
    super(message);
    this.name = 'RouterConnectionError';
  }
}

/** Identifiants invalides ou session refusee par le routeur. */
export class RouterAuthError extends RouterError {
  constructor(message: string) {
    super(message);
    this.name = 'RouterAuthError';
  }
}

/** La session HTTP a expire alors qu'une operation etait en cours. */
export class RouterSessionError extends RouterError {
  constructor(message: string) {
    super(message);
    this.name = 'RouterSessionError';
  }
}

/** La reponse du routeur n'a pas le format attendu. */
export class RouterParseError extends RouterError {
  constructor(message: string) {
    super(message);
    this.name = 'RouterParseError';
  }
}

/** La limite d'appareils autorises est atteinte. */
export class LimitReachedError extends RouterError {
  constructor(message: string) {
    super(message);
    this.name = 'LimitReachedError';
  }
}

/** Erreur renvoyee par la surface locale /api/... (convertie en ApiError cote UI). */
export class StandaloneError extends Error {
  status: number;
  auth: boolean;

  constructor(message: string, status = 400, auth = false) {
    super(message);
    this.name = 'StandaloneError';
    this.status = status;
    this.auth = auth;
  }
}
