const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const admin = require("firebase-admin");
// Load environment variables from .env file
dotenv.config();
const stripe = require('stripe')(process.env.PAYMENT_GETWAY_KEY);
const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());


const decodedKey = Buffer.from(process.env.FB_SERVICE_KEY, 'base64').toString('utf8');
const serviceAccount = JSON.parse(decodedKey);

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});


const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.a6tztk3.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

async function run() {
    try {
        // Connect the client to the server	(optional starting in v4.7)
        // await client.connect();
        const db = client.db("tourismDB");
        const packageCollection = db.collection("packages");
        const guideCollection = db.collection("guides");
        const storyCollection = db.collection("stories");
        const bookingsCollection = db.collection("bookings");
        const paymentsCollection = db.collection('payments');
        const userCollection = db.collection('users');
        // custom middlewares
        const verifyFBToken = async (req, res, next) => {
            const authHeader = req.headers.authorization;
            if (!authHeader) {
                return res.status(401).send({ message: 'unauthorized access' })
            }
            const token = authHeader.split(' ')[1];
            if (!token) {
                return res.status(401).send({ message: 'unauthorized access' })
            }

            // verify the token
            try {
                const decoded = await admin.auth().verifyIdToken(token);
                req.decoded = decoded;
                next();
            }
            catch (error) {
                return res.status(403).send({ message: 'forbidden access' })
            }
        }

        app.get("/users/search", async (req, res) => {
            const emailQuery = req.query.email;
            if (!emailQuery) {
                return res.status(400).send({ message: "Missing email query" });
            }

            const regex = new RegExp(emailQuery, "i"); // case-insensitive partial match

            try {
                const users = await userCollection
                    .find({ email: { $regex: regex } })
                    // .project({ email: 1, createdAt: 1, role: 1 })
                    .limit(10)
                    .toArray();
                res.send(users);
            } catch (error) {
                console.error("Error searching users", error);
                res.status(500).send({ message: "Error searching users" });
            }
        });

        // GET: Get user role by email
        app.get('/users/:email/role', async (req, res) => {
            try {
                const email = req.params.email;

                if (!email) {
                    return res.status(400).send({ message: 'Email is required' });
                }

                const user = await userCollection.findOne({ email });

                if (!user) {
                    return res.status(404).send({ message: 'User not found' });
                }

                res.send({ role: user.role || 'user' });
            } catch (error) {
                console.error('Error getting user role:', error);
                res.status(500).send({ message: 'Failed to get role' });
            }
        });
        // PATCH: Update user role
        app.patch('/users/:id/role', async (req, res) => {
            const userId = req.params.id;
            const { role } = req.body;

            if (!role) {
                return res.status(400).send({ message: "Role is required" });
            }

            try {
                const result = await userCollection.updateOne(
                    { _id: new ObjectId(userId) },
                    { $set: { role } }
                );

                if (result.modifiedCount === 0) {
                    return res.status(404).send({ message: "User not found or already same role" });
                }

                res.send({ message: "Role updated successfully" });
            } catch (error) {
                console.error("Failed to update role", error);
                res.status(500).send({ message: "Internal server error" });
            }
        });
        // GET: Get user role by email
        app.get('/users/:email/role', async (req, res) => {
            try {
                const email = req.params.email;

                if (!email) {
                    return res.status(400).send({ message: 'Email is required' });
                }

                const user = await userCollection.findOne({ email });

                if (!user) {
                    return res.status(404).send({ message: 'User not found' });
                }

                res.send({ role: user.role || 'user' });
            } catch (error) {
                console.error('Error getting user role:', error);
                res.status(500).send({ message: 'Failed to get role' });
            }
        });





        app.get('/admin/stats', async (req, res) => {
            try {
                const totalPaymentResult = await paymentsCollection.aggregate([
                    { $group: { _id: null, total: { $sum: "$amount" } } }
                ]).toArray();

                const totalPayment = totalPaymentResult[0]?.total || 0;

                const totalTourGuides = await userCollection.countDocuments();
                const totalClients = await userCollection.countDocuments();
                const totalPackages = await packageCollection.estimatedDocumentCount();
                const totalStories = await storyCollection.estimatedDocumentCount();

                res.send({
                    totalPayment,
                    totalTourGuides,
                    totalPackages,
                    totalClients,
                    totalStories
                });
            } catch (err) {
                res.status(500).send({ message: "Failed to load stats", error: err.message });
            }
        });
        app.get('/users/:email', async (req, res) => {
            const email = req.params.email;
            const user = await userCollection.findOne({ email });
            res.send(user);
        });
     

        app.patch('/users/:id', async (req, res) => {
            const id = req.params.id;
            const updatedData = req.body;

            const result = await userCollection.updateOne(
                { _id: new ObjectId(id) },
                { $set: updatedData }
            );

            res.send(result);
        });



        // ✅ POST /users - Save a new user
        app.post('/users', async (req, res) => {
            const user = req.body;

            const existingUser = await userCollection.findOne({ email: user.email });
            if (existingUser) {
                return res.send({ message: 'User already exists' });
            }

            const result = await userCollection.insertOne(user);
            res.send(result);
        });
        // PATCH /users/:email
        app.patch("/users/:email", async (req, res) => {
            const email = req.params.email;
            const { name, photo } = req.body;
            const result = await userCollection.updateOne(
                { email },
                { $set: { name, photo } }
            );
            res.send(result);
        });
      

        // POST /guideApplications
        app.post("/guideApplications", async (req, res) => {
            const application = req.body;
            const result = await guideApplicationsCollection.insertOne(application);
            res.send(result);
        });


        app.get('/packages', async (req, res) => {
            try {
                const result = await packageCollection.find().toArray();
                res.send(result);
            } catch (error) {
                console.error('Error fetching packages:', error);
                res.status(500).send({ error: 'Failed to fetch packages' });
            }
        });
        app.get('/packages/:id', async (req, res) => {
            const id = req.params.id;
            const package = await packageCollection.findOne({ _id: new ObjectId(id) });
            if (!package) {
                return res.status(404).send({ message: "Package not found" });
            }
            res.send(package);
        });


        // ✅ POST: Add new package
        app.post('/packages', async (req, res) => {
            const newPackage = req.body;
            const result = await packageCollection.insertOne(newPackage);
            res.status(201).send(result);
        });
        // ✅ POST: Add New Booking
        // ✅ 1. Create new booking
        app.post("/bookings", verifyFBToken, async (req, res) => {
            const booking = req.body;
            try {
                const result = await bookingsCollection.insertOne(booking);
                res.send(result);
            } catch (error) {
                res.status(500).send({ message: "Booking failed", error });
            }
        });


        // ✅ 2. Get all bookings (admin or fallback)
        app.get("/bookings", verifyFBToken, async (req, res) => {
            const email = req.query.email; // 🟡 use query param for user-specific bookings
            try {
                if (email) {
                    const result = await bookingsCollection.find({ touristEmail: email }).toArray();
                    res.send(result);
                } else {
                    const result = await bookingsCollection.find().toArray(); // fallback: all bookings
                    res.send(result);
                }
            } catch (error) {
                res.status(500).send({ message: "Failed to fetch bookings", error });
            }
        });


        // ✅ 3. Get a specific booking by ID
        app.get("/booking/:id", async (req, res) => {
            const id = req.params.id;
            try {
                const booking = await bookingsCollection.findOne({ _id: new ObjectId(id) });
                if (!booking) {
                    return res.status(404).send({ message: "Booking not found" });
                }
                res.send(booking);
            } catch (error) {
                res.status(500).send({ message: "Failed to fetch booking", error });
            }
        });


        // ✅ 4. Delete booking
        app.delete("/bookings/:id", verifyFBToken, async (req, res) => {
            const id = req.params.id;
            try {
                const result = await bookingsCollection.deleteOne({ _id: new ObjectId(id) });
                res.send(result);
            } catch (error) {
                res.status(500).send({ error: "Failed to delete booking" });
            }
        });

        // GET all assigned tours for a guide
        app.get("/bookings/assigned", verifyFBToken, async (req, res) => {
            const email = req.query.email;
            try {
                const assigned = await bookingsCollection
                    .find({ guideEmail: email })
                    .toArray();
                res.send(assigned);
            } catch (err) {
                res.status(500).send({ message: "Failed to fetch assigned tours." });
            }
        });

        app.patch("/bookings/:id/status", verifyFBToken, async (req, res) => {
            const id = req.params.id;
            const { status, payment_status } = req.body;

            try {
                const result = await bookingsCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: { status, payment_status } }
                );
                res.send(result);
            } catch (err) {
                res.status(500).send({ message: "Failed to update status and payment_status" });
            }
        });






        // ✅ 5. Update payment status to "paid"
        app.patch("/bookings/payment/:id", async (req, res) => {
            const id = req.params.id;
            try {
                const result = await bookingsCollection.updateOne(
                    { _id: new ObjectId(id) },
                    {
                        $set: {
                            payment_status: "paid",
                            status: "in-review",
                        },
                    }
                );
                res.send(result);
            } catch (error) {
                res.status(500).send({ error: "Failed to update payment status" });
            }
        });




        // ✅ GET: Random 3 packages
        app.get('/packages/random/:count', async (req, res) => {
            const count = parseInt(req.params.count);
            const result = await packageCollection.aggregate([
                { $sample: { size: count } }
            ]).toArray();
            res.send(result);
        });
        // ✅ GET: Random 6 guides
        app.get('/guides/random/:count', async (req, res) => {
            const count = parseInt(req.params.count);
            const result = await guideCollection.aggregate([
                { $sample: { size: count } }
            ]).toArray();
            res.send(result);
        });

        // Example in Express.js
        app.get('/stories/random', async (req, res) => {
            try {
                const limit = parseInt(req.query.limit) || 4;

                const randomStories = await storyCollection.aggregate([
                    { $sample: { size: limit } }
                ]).toArray();

                res.send(randomStories);
            } catch (error) {
                console.error('Failed to fetch random stories:', error);
                res.status(500).send({ message: 'Internal Server Error' });
            }
        });

        // guides API
        app.get('/guides', async (req, res) => {
            try {
                const result = await guideCollection.find().toArray();
                res.send(result);
            } catch (error) {
                console.error('Error fetching packages:', error);
                res.status(500).send({ error: 'Failed to fetch packages' });
            }
        });
        app.get('/guides', async (req, res) => {
            const approvedGuides = await guideCollection.find({ status: 'approved' }).toArray();
            res.send(approvedGuides);
        });

        app.post('/guides', async (req, res) => {
            const guide = req.body;
            const result = await guideCollection.insertOne(guide);
            res.send(result);
        });

        // POST /stories
        app.get("/stories", verifyFBToken, async (req, res) => {
            const email = req.query.email;
            try {
                const query = email ? { userEmail: email } : {};
                const result = await storyCollection.find(query).toArray();
                res.send(result);
            } catch (error) {
                res.status(500).send({ message: "Failed to fetch stories", error });
            }
        });
        app.delete("/stories/:id", async (req, res) => {
            const id = req.params.id;
            try {
                const result = await storyCollection.deleteOne({ _id: new ObjectId(id) });
                res.send(result);
            } catch (error) {
                res.status(500).send({ error: "Failed to delete story" });
            }
        });
        app.put('/stories/:id', async (req, res) => {
            try {
                const id = req.params.id;
                const updatedStory = req.body;

                const result = await storyCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: updatedStory }
                );

                res.send(result);
            } catch (error) {
                console.error("Error updating story:", error);
                res.status(500).send({ message: "Failed to update story", error });
            }
        });

        app.patch("/stories/remove-image/:id", async (req, res) => {
            const { id } = req.params;
            const { imageUrl } = req.body;
            try {
                const result = await storyCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $pull: { images: imageUrl } }
                );
                res.send(result);
            } catch (error) {
                res.status(500).send({ message: "Failed to remove image", error });
            }
        });

        app.post('/stories', async (req, res) => {
            const story = req.body;
            const result = await storyCollection.insertOne(story);
            res.send(result);
        });
        app.put("/stories/:id", async (req, res) => {
            const { id } = req.params;
            const { title, text } = req.body;
            const result = await storyCollection.updateOne(
                { _id: new ObjectId(id) },
                { $set: { title, text } }
            );
            res.send(result);
        });
        app.patch("/stories/remove-images/:id", async (req, res) => {
            const { id } = req.params;
            const { images } = req.body;
            const result = await storyCollection.updateOne(
                { _id: new ObjectId(id) },
                { $pull: { images: { $in: images } } }
            );
            res.send(result);
        });
        app.patch("/stories/add-images/:id", async (req, res) => {
            const { id } = req.params;
            const { images } = req.body;
            const result = await storyCollection.updateOne(
                { _id: new ObjectId(id) },
                { $push: { images: { $each: images } } }
            );
            res.send(result);
        });
        // Story details route - Get single story by ID
        app.get("/stories/:id", async (req, res) => {
            try {
                const id = req.params.id;
                const story = await storyCollection.findOne({ _id: new ObjectId(id) });

                if (!story) {
                    return res.status(404).send({ message: "Story not found" });
                }

                res.send(story);
            } catch (error) {
                res.status(500).send({ message: "Failed to fetch story", error });
            }
        });


        app.get('/bookings/:id', async (req, res) => {
            try {
                const bookingId = req.params.id;
                const result = await bookingsCollection.findOne({ _id: new ObjectId(bookingId) });

                if (!result) return res.status(404).send({ message: 'Booking not found' });

                res.send(result);
            } catch (err) {
                console.error(err);
                res.status(500).send({ message: 'Error fetching booking' });
            }
        });

        app.post('/create-payment-intent', async (req, res) => {
            try {
                const { amountInCents, bookingId } = req.body;

                const paymentIntent = await stripe.paymentIntents.create({
                    amount: amountInCents,
                    currency: 'usd',
                    payment_method_types: ['card'],
                    metadata: { bookingId: bookingId }
                });

                res.send({ clientSecret: paymentIntent.client_secret });
            } catch (err) {
                console.error('Error creating payment intent:', err);
                res.status(500).send({ message: 'Failed to create payment intent' });
            }
        });


        app.post('/payments', async (req, res) => {
            try {
                const payment = req.body;

                // Save to payments collection
                const result = await paymentsCollection.insertOne(payment);

                // Update corresponding booking as paid
                const bookingId = payment.bookingId;
                await bookingsCollection.updateOne(
                    { _id: new ObjectId(bookingId) },
                    {
                        $set: {
                            status: 'in-review',
                            payment_status: 'paid',
                            transactionId: payment.transactionId
                        }
                    }
                );

                // ✅ Return insertedId properly
                res.send({ insertedId: result.insertedId });

            } catch (err) {
                console.error('Error saving payment:', err);
                res.status(500).send({ message: 'Payment saving failed' });
            }
        });



        // Send a ping to confirm a successful connection
        // await client.db("admin").command({ ping: 1 });
        // console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {
        // Ensures that the client will close when you finish/error
        // await client.close();
    }
}
run().catch(console.dir);



// Sample route
app.get('/', (req, res) => {
    res.send('Tourism Management System Server is running');
});

// Start the server
app.listen(port, () => {
    console.log(`Server is listening on port ${port}`);
});