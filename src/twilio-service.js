const twilio = require('twilio');
const { logger, maskPhone } = require('./logger');

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const twilioPhone = process.env.TWILIO_PHONE_NUMBER;
const companyName = process.env.COMPANY_NAME || 'SecureVerify';
const webhookBaseUrl = process.env.WEBHOOK_BASE_URL;

let client = null;

function getClient() {
    if (!client) {
        if (!accountSid || !authToken) {
            throw new Error('Twilio credentials not configured');
        }
        client = twilio(accountSid, authToken);
    }
    return client;
}

/**
 * Generate TwiML for the verification call
 * @param {string} callSid - Call SID for callback identification
 * @param {boolean} isRetry - Whether this is a retry after no input
 * @returns {string} TwiML XML
 */
function generateTwiML(callSid, isRetry = false) {
    const VoiceResponse = twilio.twiml.VoiceResponse;
    const response = new VoiceResponse();

    if (isRetry) {
        response.say(
            { voice: 'Polly.Matthew' },
            "We didn't receive any input. Let's try again."
        );
    }

    const gather = response.gather({
        numDigits: 8,
        minDigits: 4,
        finishOnKey: '#',
        timeout: 15,
        action: `${webhookBaseUrl}/twilio/gather?callSid=${callSid}`,
        method: 'POST'
    });

    gather.say(
        { voice: 'Polly.Matthew' },
        `Hello, this is ${companyName} automated verification line. ` +
        `If you are expecting this call, please enter the verification code you recently received, ` +
        `followed by the pound key. If you did not expect this call, please hang up now.`
    );

    // If no input, redirect to retry (only once)
    if (!isRetry) {
        response.redirect(
            { method: 'POST' },
            `${webhookBaseUrl}/twilio/no-input?callSid=${callSid}`
        );
    } else {
        response.say(
            { voice: 'Polly.Matthew' },
            "No input received. Thank you for calling. Goodbye."
        );
        response.hangup();
    }

    return response.toString();
}

/**
 * Initiate an outbound call
 * @param {string} phoneNumber - Number to call (E.164 format)
 * @param {string} callSid - Identifier for this call session
 * @param {string} fromNumber - Optional custom caller ID (must be verified or owned)
 * @returns {Promise<object>} Twilio call object
 */
async function initiateCall(phoneNumber, callSid, fromNumber = null) {
    const twilioClient = getClient();
    const callerID = fromNumber || twilioPhone;

    logger.info('Initiating call', {
        to: maskPhone(phoneNumber),
        from: maskPhone(callerID),
        callSid
    });

    const call = await twilioClient.calls.create({
        to: phoneNumber,
        from: callerID,
        twiml: generateTwiML(callSid),
        statusCallback: `${webhookBaseUrl}/twilio/status?callSid=${callSid}`,
        statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed', 'failed', 'busy', 'no-answer'],
        statusCallbackMethod: 'POST',
        timeout: 30
    });

    logger.info('Call initiated', { phone: maskPhone(phoneNumber), twilioCallSid: call.sid });
    return call;
}

/**
 * Validate Twilio webhook signature
 * @param {string} signature - X-Twilio-Signature header
 * @param {string} url - Full webhook URL
 * @param {object} params - Request body params
 * @returns {boolean}
 */
function validateSignature(signature, url, params) {
    return twilio.validateRequest(authToken, signature, url, params);
}

module.exports = {
    initiateCall,
    generateTwiML,
    validateSignature,
    getClient
};
