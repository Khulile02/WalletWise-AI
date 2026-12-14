import axios from "axios";

// MAIN WALLETWISE API CLIENT
const apiClient = axios.create({
  baseURL: "http://localhost:5000/api/v1",

  headers: {
    "Content-Type": "application/json",
  },

  timeout: 10000,
});

// RESPONSE ERROR HANDLING
apiClient.interceptors.response.use(
  (response) => response,

  (error) => {
    const message =
      error.response?.data?.message ||
      error.message ||
      "Something went wrong.";

    console.error("API ERROR:", message);

    return Promise.reject(error);
  }
);

export default apiClient;