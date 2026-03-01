const Telnyx = require('telnyx');
const { logger, maskPhone } = require('./logger');

const apiKey = process.env.TELNYX_API_KEY;
const telnyxPhone = process.env.TELNYX_PHONE_NUMBER;
const connectionId = process.env.TELNYX_CONNECTION_ID;
const companyName = process.env.COMPANY_NAME || 'SecureVerify';
const webhookBaseUrl = process.env.WEBHOOK_BASE_URL;

let telnyx = null;

function getClient() {
    if (!telnyx) {
        if (!apiKey) {
            throw new Error('Telnyx API key not configured');
        }
        telnyx = Telnyx(apiKey);
    }
    return telnyx;
}

/**
 * Generate TeXML for the verification call (Telnyx's TwiML equivalent)
 * @param {string} callControlId - Call control ID for callback identification
 * @param {boolean} isRetry - Whether this is a retry after no input
 * @returns {string} TeXML
 */
function generateTeXML(callControlId, isRetry = false) {
    let texml = '<?xml version="1.0" encoding="UTF-8"?><Response>';

    if (isRetry) {
        texml += `<Say voice="alice">We didn't receive any input. Let's try again.</Say>`;
    }

    texml += `<Gather numDigits="8" minDigits="4" finishOnKey="#" timeout="15" action="${webhookBaseUrl}/telnyx/gather?callId=${callControlId}" method="POST">`;
    texml += `<Say voice="alice">Hello, this is ${companyName} automated verification line. `;
    texml += `If you are expecting this call, please enter the verification code you recently received, `;
    texml += `followed by the pound key. If you did not expect this call, please hang up now.</Say>`;
    texml += `</Gather>`;

    if (!isRetry) {
        texml += `<Redirect method="POST">${webhookBaseUrl}/telnyx/no-input?callId=${callControlId}</Redirect>`;
    } else {
        texml += `<Say voice="alice">No input received. Thank you for calling. Goodbye.</Say>`;
        texml += `<Hangup/>`;
    }

    texml += '</Response>';
    return texml;
}

/**
 * Initiate an outbound call via Telnyx
 * @param {string} phoneNumber - Number to call (E.164 format)
 * @param {string} callId - Identifier for this call session
 * @param {string} fromNumber - Optional custom caller ID
 * @returns {Promise<object>} Telnyx call object
 */
async function initiateCall(phoneNumber, callId, fromNumber = null) {
    const client = getClient();
    const callerID = fromNumber || telnyxPhone;

    logger.info('Initiating Telnyx call', {
        to: maskPhone(phoneNumber),
        from: maskPhone(callerID),
        callId,
        connectionId
    });

    try {
        // Telnyx Call Control API
        const response = await client.calls.create({
            connection_id: connectionId,
            to: phoneNumber,
            from: callerID,
            webhook_url: `${webhookBaseUrl}/telnyx/events?callId=${callId}`,
            webhook_url_method: 'POST',
            answering_machine_detection: 'disabled',
            timeout_secs: 30
        });

        const callControlId = response.data?.call_control_id || response.call_control_id;

        logger.info('Telnyx call initiated', {
            phone: maskPhone(phoneNumber),
            callControlId
        });

        return {
            sid: callControlId,
            callControlId
        };
    } catch (err) {
        // Log full error details
        const errorDetails = err.response?.data || err.raw || err.message || err;
        logger.error('Telnyx call failed', {
            error: err.message,
            details: JSON.stringify(errorDetails),
            code: err.code,
            status: err.response?.status
        });
        throw new Error(err.message || JSON.stringify(errorDetails) || 'Telnyx call failed');
    }
}

/**
 * Answer a call with TeXML
 */
async function answerWithTeXML(callControlId, callId) {
    const client = getClient();

    try {
        await client.calls.answer(callControlId, {
            texml: generateTeXML(callId)
        });
    } catch (err) {
        logger.error('Failed to answer with TeXML', { error: err.message });
    }
}

/**
 * Speak text on an active call
 */
async function speak(callControlId, text) {
    const client = getClient();

    try {
        await client.calls.speak(callControlId, {
            payload: text,
            voice: 'female',
            language: 'en-US'
        });
    } catch (err) {
        logger.error('Failed to speak', { error: err.message });
    }
}

/**
 * Gather digits from caller
 */
async function gatherDigits(callControlId, callId) {
    const client = getClient();

    try {
        await client.calls.gather_using_speak(callControlId, {
            payload: `Hello, this is ${companyName} automated verification line. If you are expecting this call, please enter the verification code you recently received, followed by the pound key. If you did not expect this call, please hang up now.`,
            voice: 'female',
            language: 'en-US',
            minimum_digits: 4,
            maximum_digits: 8,
            terminating_digit: '#',
            timeout_millis: 15000,
            client_state: Buffer.from(JSON.stringify({ callId, retry: false })).toString('base64')
        });
    } catch (err) {
        logger.error('Failed to gather digits', { error: err.message });
    }
}

/**
 * Hang up a call
 */
async function hangup(callControlId) {
    const client = getClient();

    try {
        await client.calls.hangup(callControlId);
    } catch (err) {
        logger.error('Failed to hangup', { error: err.message });
    }
}

module.exports = {
    initiateCall,
    generateTeXML,
    answerWithTeXML,
    speak,
    gatherDigits,
    hangup,
    getClient
};
