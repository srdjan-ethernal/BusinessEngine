// Frozen translation targets for historical browser records; never new-project templates.
window.LEGACY_DEMO_TRANSLATIONS = [
  {
    id:'robot-factory',version:1,created:true,activeStep:4,savedAt:0,
    params:{name:'Robot factory',industry:'Robotics and automation',capital:150000,roi:18,region:'Serbia and DACH',advantages:'10 years of automation experience, a team of 3 engineers and a network of 40 manufacturing companies.',linkedin:'https://robot-factory.example/linkedin',website:'https://robot-factory.example',notes:'Modular robotic cells, installation and annual service for manufacturing companies.'},
    phases:[18000,20000,24000,22000].map(elapsed=>({status:'complete',started:0,elapsed})),
    meta:{kind:'robot',status:'active',startedOn:'2026-01-15',preparedOn:'2025-11-03',earned:184600,profit:42680,orders:46,customers:18,
      monthlyRevenue:[{month:'May',value:14800},{month:'Jun',value:16200},{month:'Jul',value:18500},{month:'Aug',value:21400},{month:'Sep',value:24600},{month:'Oct',value:25100}],
      description:'Design and sale of modular robotic cells, including integration, training and service.',nextAction:'Prepare the next proposal for two pilot cells.',
      activity:[{date:'2026-10-09',label:'New installation',description:'Delivered a robotic palletizing cell. Demo revenue: €18,500.'},{date:'2026-10-06',label:'Service contract',description:'Signed a demo annual service agreement for three existing cells.'},{date:'2026-01-15',label:'Business launched',description:'First customer delivery after completing validation.'},{date:'2025-12-22',label:'Sales validation',description:'Finalists were tested through demo preorders.'}],
      assets:[{title:'Sales website',type:'Website',description:'Robotic cell offerings, demo requests and sales contact.'},{title:'Robotic cell catalog',type:'Catalog',description:'Palletizing, quality control, packaging and service packages.'},{title:'B2B sales process',type:'Sales',description:'Inquiry → customer conversation → pilot → proposal → installation.'},{title:'Operations plan',type:'Operations',description:'The founder approves proposals, engineers lead implementation and the service team provides support.'}]}
  },
  {
    id:'dropshipping',version:1,created:true,activeStep:4,savedAt:0,
    params:{name:'Dropshipping',industry:'E-commerce and dropshipping',capital:12000,roi:12,region:'EU and Serbia',advantages:'Online sales experience, two suppliers and an Instagram audience of 12,000 followers.',linkedin:'https://dropshipping-demo.example/instagram',website:'https://dropshipping-demo.example',notes:'Online store for home and desk accessories. Fulfillment through partner suppliers.'},
    phases:[18000,20000,24000,22000].map(elapsed=>({status:'complete',started:0,elapsed})),
    meta:{kind:'dropshipping',status:'active',startedOn:'2026-05-17',preparedOn:'2026-03-02',earned:32450,profit:6120,orders:487,customers:362,
      monthlyRevenue:[{month:'May',value:2200},{month:'Jun',value:3800},{month:'Jul',value:4900},{month:'Aug',value:5600},{month:'Sep',value:6500},{month:'Oct',value:9450}],
      description:'Online store with carefully selected home accessories, fulfilled by partner suppliers.',nextAction:'Compare the profitability of the three best-selling products.',
      activity:[{date:'2026-10-10',label:'Sales performance',description:'32 demo orders in one week; revenue of €2,180.'},{date:'2026-10-07',label:'Catalog updated',description:'Added six new products for desk organization.'},{date:'2026-05-17',label:'Store launched',description:'Sales began after product and supplier testing.'},{date:'2026-04-28',label:'Demand confirmed',description:'A demo campaign confirmed interest in the first collection.'}],
      assets:[{title:'Online store',type:'Website',description:'Product collections, shopping cart and checkout flow — demo description.'},{title:'Product catalog',type:'Catalog',description:'Home accessories, desk organization and selected gifts.'},{title:'Campaigns and email sequences',type:'Marketing',description:'Instagram ads, new customer welcome emails and abandoned cart messages.'},{title:'Fulfillment and support plan',type:'Operations',description:'Checking partner stock, tracking deliveries and responding to customers.'}]}
  },
  {
    id:'amazon-referrals',version:1,created:true,activeStep:1,savedAt:0,
    params:{name:'Amazon referrals',industry:'Affiliate marketing',capital:2500,roi:6,region:'DACH',advantages:'Content and SEO knowledge, a technology blog and an email list of 800 subscribers.',linkedin:'https://affiliate-demo.example/social',website:'https://affiliate-demo.example',notes:'Content recommending home office products. Demo affiliate model; no active partner account.'},
    phases:[{status:'idle',started:0,elapsed:0},{status:'idle',started:0,elapsed:0},{status:'idle',started:0,elapsed:0},{status:'idle',started:0,elapsed:0}],
    meta:{kind:'affiliate',status:'planning',startedOn:null,preparedOn:'2026-10-04',earned:0,profit:0,orders:0,customers:0,monthlyRevenue:[],
      description:'A plan for product recommendation content with revenue from demo affiliate commissions.',nextAction:'Start Product Market Fit and select the most promising niches.',
      activity:[{date:'2026-10-04',label:'Preparation started',description:'Saved initial parameters, audience, budget and target payback period.'}],
      assets:[{title:'Content plan',type:'Content',description:'Buying guides, comparisons and product reviews — not published yet.'},{title:'Planned website',type:'Website',description:'Demo concept for a home office blog. The business has not launched yet.'},{title:'Validation plan',type:'Draft',description:'Check the audience, traffic and conversions before adding affiliate offers.'}]}
  }
];

// Public simulation only; IDs remain stable for saved-browser compatibility. Existing user records are not rewritten.
window.DEMO_BUSINESSES = [
  {
    "id": "robot-factory",
    "version": 1,
    "created": true,
    "activeStep": 4,
    "savedAt": 0,
    "params": {
      "name": "Robot Factory AI",
      "industry": "Industrial quality intelligence",
      "capital": 150000,
      "roi": 18,
      "region": "Europe",
      "forgePolicyVersion": 1,
      "advantages": "Synthetic B2B domain team, licensed sample corpus and a company network for controlled pilots.",
      "linkedin": "https://www.linkedin.com/company/forge-businessengine/",
      "website": "https://robot-factory.example",
      "notes": "Manufacturing quality directors use domain AI to prioritize inspection exceptions and produce auditable evidence. LinkedIn explainer marketing only. Paid pilot with criteria-based full refund; three annual subscription tiers; referral share 50% of gross pilot after guarantee closure."
    },
    "phases": [
      {
        "status": "complete",
        "started": 0,
        "elapsed": 18000
      },
      {
        "status": "complete",
        "started": 0,
        "elapsed": 20000
      },
      {
        "status": "complete",
        "started": 0,
        "elapsed": 24000
      },
      {
        "status": "complete",
        "started": 0,
        "elapsed": 22000
      }
    ],
    "meta": {
      "kind": "robot",
      "status": "active",
      "startedOn": "2026-10-01",
      "preparedOn": "2026-09-01",
      "earned": 24000,
      "profit": 6000,
      "orders": 6,
      "customers": 4,
      "monthlyRevenue": [
        {
          "month": "Oct",
          "value": 8000
        },
        {
          "month": "Nov",
          "value": 16000
        }
      ],
      "description": "An AI-first B2B inspection platform with a proprietary industrial-domain model. All outcomes are simulated demo data.",
      "nextAction": "Review the next B2B paid-pilot proposal and its frozen success criteria.",
      "activity": [
        {
          "date": "2026-10-01",
          "label": "Simulated paid-pilot workflow",
          "description": "Synthetic pilot payments and annual offers illustrate the workflow; no actual customer or money movement."
        }
      ],
      "assets": [
        {
          "title": "Proprietary domain AI plan",
          "type": "AI model",
          "description": "Model/data rights, owned domain pipeline and evaluation evidence. Demo illustration, not independently verified artifacts."
        },
        {
          "title": "LinkedIn explainer campaign",
          "type": "Marketing",
          "description": "B2B posts with video scripts, actual-media preview and approval before publishing."
        },
        {
          "title": "Paid pilot and annual tiers",
          "type": "Sales",
          "description": "Pre-agreed criteria, conditional full refund and three annual subscription tiers."
        },
        {
          "title": "Referral network",
          "type": "Partners",
          "description": "50% of the gross paid pilot after successful guarantee closure; no automatic transfers."
        }
      ]
    }
  },
  {
    "id": "dropshipping",
    "version": 1,
    "created": true,
    "activeStep": 4,
    "savedAt": 0,
    "params": {
      "name": "AI Procurement OS",
      "industry": "B2B procurement intelligence",
      "capital": 60000,
      "roi": 18,
      "region": "Europe",
      "forgePolicyVersion": 1,
      "advantages": "Synthetic B2B domain team, licensed sample corpus and a company network for controlled pilots.",
      "linkedin": "https://www.linkedin.com/company/forge-businessengine/",
      "website": "https://procurement-ai.example",
      "notes": "A proprietary supplier-domain RAG model uses licensed procurement data and an owner-controlled evaluation suite. LinkedIn explainer marketing only. Paid pilot with criteria-based full refund; three annual subscription tiers; referral share 50% of gross pilot after guarantee closure."
    },
    "phases": [
      {
        "status": "complete",
        "started": 0,
        "elapsed": 18000
      },
      {
        "status": "complete",
        "started": 0,
        "elapsed": 20000
      },
      {
        "status": "complete",
        "started": 0,
        "elapsed": 24000
      },
      {
        "status": "complete",
        "started": 0,
        "elapsed": 22000
      }
    ],
    "meta": {
      "kind": "custom",
      "status": "active",
      "startedOn": "2026-10-01",
      "preparedOn": "2026-09-01",
      "earned": 24000,
      "profit": 6000,
      "orders": 6,
      "customers": 4,
      "monthlyRevenue": [
        {
          "month": "Oct",
          "value": 8000
        },
        {
          "month": "Nov",
          "value": 16000
        }
      ],
      "description": "Domain AI for procurement teams, supplier evidence and sourcing decisions. All outcomes are simulated demo data.",
      "nextAction": "Review the next B2B paid-pilot proposal and its frozen success criteria.",
      "activity": [
        {
          "date": "2026-10-01",
          "label": "Simulated paid-pilot workflow",
          "description": "Synthetic pilot payments and annual offers illustrate the workflow; no actual customer or money movement."
        }
      ],
      "assets": [
        {
          "title": "Proprietary domain AI plan",
          "type": "AI model",
          "description": "Model/data rights, owned domain pipeline and evaluation evidence. Demo illustration, not independently verified artifacts."
        },
        {
          "title": "LinkedIn explainer campaign",
          "type": "Marketing",
          "description": "B2B posts with video scripts, actual-media preview and approval before publishing."
        },
        {
          "title": "Paid pilot and annual tiers",
          "type": "Sales",
          "description": "Pre-agreed criteria, conditional full refund and three annual subscription tiers."
        },
        {
          "title": "Referral network",
          "type": "Partners",
          "description": "50% of the gross paid pilot after successful guarantee closure; no automatic transfers."
        }
      ]
    }
  },
  {
    "id": "amazon-referrals",
    "version": 1,
    "created": true,
    "activeStep": 1,
    "savedAt": 0,
    "params": {
      "name": "AI Compliance Desk",
      "industry": "B2B compliance operations",
      "capital": 25000,
      "roi": 18,
      "region": "Europe",
      "forgePolicyVersion": 1,
      "advantages": "Synthetic B2B domain team, licensed sample corpus and a company network for controlled pilots.",
      "linkedin": "https://www.linkedin.com/company/forge-businessengine/",
      "website": "https://compliance-ai.example",
      "notes": "Develop a licensed domain corpus, retrieval pipeline and measurable evaluation before offering a paid pilot. LinkedIn explainer marketing only. Paid pilot with criteria-based full refund; three annual subscription tiers; referral share 50% of gross pilot after guarantee closure."
    },
    "phases": [
      {
        "status": "idle",
        "started": 0,
        "elapsed": 0
      },
      {
        "status": "idle",
        "started": 0,
        "elapsed": 0
      },
      {
        "status": "idle",
        "started": 0,
        "elapsed": 0
      },
      {
        "status": "idle",
        "started": 0,
        "elapsed": 0
      }
    ],
    "meta": {
      "kind": "custom",
      "status": "planning",
      "startedOn": null,
      "preparedOn": "2026-09-01",
      "earned": 0,
      "profit": 0,
      "orders": 0,
      "customers": 0,
      "monthlyRevenue": [],
      "description": "A planned domain-AI workspace for business compliance evidence. All outcomes are simulated demo data.",
      "nextAction": "Prepare the B2B opportunity and proprietary domain-model development plan.",
      "activity": [
        {
          "date": "2026-10-01",
          "label": "AI-first venture planned",
          "description": "No model, customer, payment or successful pilot is claimed."
        }
      ],
      "assets": [
        {
          "title": "Proprietary domain AI plan",
          "type": "AI model",
          "description": "Model/data rights, owned domain pipeline and evaluation evidence. Demo illustration, not independently verified artifacts."
        },
        {
          "title": "LinkedIn explainer campaign",
          "type": "Marketing",
          "description": "B2B posts with video scripts, actual-media preview and approval before publishing."
        },
        {
          "title": "Paid pilot and annual tiers",
          "type": "Sales",
          "description": "Pre-agreed criteria, conditional full refund and three annual subscription tiers."
        },
        {
          "title": "Referral network",
          "type": "Partners",
          "description": "50% of the gross paid pilot after successful guarantee closure; no automatic transfers."
        }
      ]
    }
  }
];
