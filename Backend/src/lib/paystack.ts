import axios from "axios";

const paystackClient = axios.create({
  baseURL: "https://api.paystack.co",
  headers: {
    Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
    "Content-Type": "application/json",
  },
});

const API_URL = process.env.API_URL || "https://two2-logistics.onrender.com";

/** `data` of POST /transaction/initialize */
export type PaystackInitData = {
  authorization_url: string;
  access_code: string;
  reference: string;
};
/** `data` of GET /transaction/verify/:reference (fields we use) */
export type PaystackVerifyData = {
  status: string; // "success" | "failed" | "abandoned" | ...
  amount: number; // kobo
  currency: string;
  reference: string;
};

export const initializeTransaction = async (
  email: string,
  amountInKobo: number,
  metadata: object,
  reference: string,
  channels?: string[],
): Promise<PaystackInitData> => {
  const response = await paystackClient.post("/transaction/initialize", {
    email,
    amount: amountInKobo,
    reference,
    metadata,
    callback_url: `${API_URL}/api/payments/callback`,
    ...(channels && { channels }),
  });
  return response.data.data;
};

export const verifyTransaction = async (
  reference: string,
): Promise<PaystackVerifyData> => {
  const response = await paystackClient.get(`/transaction/verify/${reference}`);
  return response.data.data;
};
