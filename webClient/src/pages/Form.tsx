import { useState, type FormEvent } from 'react';

const Login = () => {

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
    
        const formData = new FormData();
        formData.append("email", email);
        formData.append("pass", password);
    
        const response = await fetch("/src/server/login.php", {
          method: "POST",
          body: formData,
        });
    
        const result = await response.text();
        console.log(result);
      };

    return (
        <div className="relative min-h-screen w-full flex items-center justify-center bg-[#1e2d2f] overflow-hidden">
            <div
                className="absolute inset-0 z-0 bg-cover bg-center opacity-40"
                style={{ backgroundImage: "url('https://images.unsplash.com/photo-1502232430042-c2a22c072237?q=80&w=2070')" }}
            >
                <div className="absolute inset-0 bg-gradient-to-b from-[#1e2d2f] via-transparent to-[#1e2d2f]"></div>
            </div>

            {/* Card del Login */}
            <div
                className="relative z-10 w-full max-w-md p-10 backdrop-blur-md rounded-2xl border-2 mx-4 shadow-2xl"
                style={{
                    backgroundColor: 'rgba(30, 45, 47, 0.7)', // Il tuo --background-color con un po' più di opacità per leggibilità
                    borderColor: '#c57b57' // Il tuo --border-color
                }}
            >
                <h2 className="text-3xl font-bold mb-8" style={{ color: '#defff2' }}>
                    Accedi
                </h2>

                <form action={
                    () =>{
                        //let result = document.querySelector('.result')!;
                        let pass = (document.querySelector('#pass') as HTMLInputElement).value;
                        let email = (document.querySelector('#email') as HTMLInputElement).value;

                        // Creating a XHR object
                        let xhr = new XMLHttpRequest();
                        let url = "http://localhost/dashboard/progetto_fine_anno/streaming_service/server/login.php";

                        // open a connection
                        xhr.open("POST", url, true);

                        // Set the request header i.e. which type of content you are sending
                        xhr.setRequestHeader("Content-Type", "application/json");

                        // Create a state change callback
                        xhr.onreadystatechange = function () {
                            if (xhr.readyState === 4 && xhr.status === 200) {
                            
                                // Print received data from server
                                console.log(this.responseText);
                            
                            }
                        };
                    
                        // Converting JSON data to string
                       
                        var data = JSON.stringify({ "pass": pass, "email": email,  });
                        console.log(data);
                        // Sending data with the request
                        xhr.send(data);
                    } 
                }  
                    className="space-y-6 w-full"
                    method='POST'>
                    <div className="space-y-4">
                        {/* Input Email */}
                        <input
                            type="email"
                            id='email'
                            placeholder="Email"
                            name='email'
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full px-5 py-4 rounded-xl outline-none border transition-all placeholder-opacity-50"
                            style={{
                                backgroundColor: 'rgba(30, 45, 47, 0.8)',
                                borderColor: '#c57b57',
                                color: '#defff2'
                            }}
                            required
                        />

                        {/* Input Password */}
                        <input
                            type="password"
                            placeholder="Password"
                            id='pass'
                            name='pass'
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="w-full px-5 py-4 rounded-xl outline-none border transition-all placeholder-opacity-50"
                            style={{
                                backgroundColor: 'rgba(30, 45, 47, 0.8)',
                                borderColor: '#c57b57',
                                color: '#defff2'
                            }}
                            required
                        />
                    </div>

                    {/* Bottone Login usando il tuo --background-white come colore base e --color per il testo */}
                    <button
                        type="submit"
                        className="w-full py-4 font-bold rounded-xl transition-all duration-300 transform active:scale-95 shadow-lg"
                        style={{
                            backgroundColor: '#bfddbb', // Il tuo --background-white
                            color: '#1e2d2f' // Testo scuro per contrasto
                        }}
                    >
                        Accedi
                    </button>

                    <div className="flex items-center justify-between text-sm" style={{ color: '#f1ab86' }}>
                        <label className="flex items-center cursor-pointer">
                            <input type="checkbox" className="mr-2 accent-[#c57b57]" />
                            <span>Ricordami</span>
                        </label>
                        <a href="#" className="hover:underline">Serve aiuto?</a>
                    </div>
                </form>

                <div className="mt-12 pt-6 border-t border-[#c57b57]/30 text-sm" style={{ color: '#f1ab86' }}>
                    <p>
                        Nuovo utente?
                        <a href="#" className="font-bold ml-1 hover:underline float-right" style={{ color: '#defff2' }}>
                            Registrati ora
                        </a>
                    </p>
                </div>
            </div>
        </div>
    );
};

export default Login
