// The 13th Month form as first set up (from Youform). The same content is in supabase/forms.sql;
// this copy is for demo mode in /team (/team?demo).
export const THIRTEENTH_MONTH = {
  "title": "Claim Your 13th Month.",
  "intro": "We're inviting selected creators to take part in the 13th Month challenge. Share your details and creator profile so our team can follow up with the next steps.",
  "cta": "Let's Begin",
  "mark": "13",
  "colour": "purple",
  "kind": "creator",
  "campaign": "13th Month challenge",
  "open": true,
  "closedNote": "Applications for the 13th Month challenge are closed. Thanks for your interest.",
  "side": {
    "heading": "Tell Us About You.",
    "body": "It takes about two minutes. We'll read every answer and reach out to the creators we pick with the next steps.",
    "nudgeTitle": "Selected creators only.",
    "nudgeBody": "If this link was shared with you, you're already on our list. Tell us how you'd make the challenge your own."
  },
  "privacy": "We only use these details for the 13th Month challenge.",
  "done": {
    "title": "You're In. Thanks For Applying.",
    "body": "We've got your answers for the 13th Month challenge. Our team will review them and reach out to selected creators with the next steps."
  },
  "questions": [
    {
      "id": "q1",
      "type": "short",
      "label": "Your Name",
      "placeholder": "Your full name",
      "required": true,
      "key": "name"
    },
    {
      "id": "q2",
      "type": "email",
      "label": "Email Address",
      "placeholder": "you@example.com",
      "required": true,
      "key": "email"
    },
    {
      "id": "q3",
      "type": "phone",
      "label": "Phone or WhatsApp Number",
      "placeholder": "+234",
      "required": false,
      "key": "phone"
    },
    {
      "id": "q4",
      "type": "link",
      "label": "Main Social Media Profile Link",
      "placeholder": "https://",
      "required": true,
      "key": "handle"
    },
    {
      "id": "q5",
      "type": "many",
      "label": "Which Platforms Do You Actively Create On?",
      "required": true,
      "options": [
        "Instagram",
        "TikTok",
        "YouTube",
        "Facebook",
        "X / Twitter"
      ],
      "other": true,
      "key": "platform"
    },
    {
      "id": "q6",
      "type": "dropdown",
      "label": "What Kind of Content Do You Create?",
      "required": true,
      "options": [
        "Lifestyle",
        "Fashion and beauty",
        "Food and beverage",
        "Travel",
        "Music and entertainment",
        "Fitness and wellness",
        "Business and education",
        "Comedy",
        "Other"
      ],
      "key": "content_type"
    },
    {
      "id": "q7",
      "type": "short",
      "label": "Approximate Follower Count",
      "placeholder": "For example: 25,000 followers",
      "required": true,
      "key": "followers"
    },
    {
      "id": "q8",
      "type": "long",
      "label": "Why Would You Like To Join Vernacular's 13th Month Challenge?",
      "placeholder": "Tell us what makes this challenge exciting for you.",
      "required": true
    },
    {
      "id": "q9",
      "type": "long",
      "label": "How Would You Bring The 13th Month Challenge To Life?",
      "placeholder": "Share your creative idea or concept.",
      "required": true
    },
    {
      "id": "q10",
      "type": "one",
      "label": "Are You Available To Take Part If Selected?",
      "required": true,
      "options": [
        "Yes, I'm available",
        "I'd like to discuss the timing"
      ]
    },
    {
      "id": "q11",
      "type": "agree",
      "label": "I agree that Vernacular may contact me about this challenge.",
      "required": true
    }
  ]
};
