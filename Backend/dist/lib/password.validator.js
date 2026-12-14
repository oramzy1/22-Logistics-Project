"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PASSWORD_RULES = void 0;
exports.validatePassword = validatePassword;
exports.PASSWORD_RULES = {
    minLength: 8,
    requireUppercase: /[A-Z]/,
    requireLowercase: /[a-z]/,
    requireSpecial: /[@&$!#%^*?~`\-_+=<>]/,
};
function validatePassword(password) {
    const errors = [];
    if (!password || password.length < exports.PASSWORD_RULES.minLength) {
        errors.push("Minimum 8 characters");
    }
    if (!exports.PASSWORD_RULES.requireUppercase.test(password)) {
        errors.push("At least 1 uppercase character (A, B, C...)");
    }
    if (!exports.PASSWORD_RULES.requireLowercase.test(password)) {
        errors.push("At least 1 lowercase character (a, b, c...)");
    }
    if (!exports.PASSWORD_RULES.requireSpecial.test(password)) {
        errors.push("At least 1 special character (@, &, $...)");
    }
    return { valid: errors.length === 0, errors };
}
