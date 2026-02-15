import { useState, type FormEvent } from 'react';

const Login = () => {

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    const handleSubmit = async (e: FormEvent) => {
        //let result = document.querySelector('.result')!;
        let pass = (document.querySelector('#pass') as HTMLInputElement).value;
        let email = (document.querySelector('#email') as HTMLInputElement).value;

        // Creating a XHR object
        let xhr = new XMLHttpRequest();
                    

        //let url = "http://localhost/dashboard/progetto_fine_anno/streaming_service/server/login.php";
        let url = 'http://localhost/login.php';
        // open a connection
        xhr.open("POST", url, true);

        // Set the request header i.e. which type of content you are sending
        xhr.setRequestHeader("Content-Type", "application/json");

        // Create a state change callback
        xhr.onreadystatechange = function () {
        if (xhr.readyState === 4 && xhr.status === 200) {
                            
        // Print received data from server
            console.log(this.responseText);
                   
            if(this.responseText.length > 0)
                console.log('confirmed');
            }
        };
                    
        // Converting JSON data to string
                       
        var data = JSON.stringify({ "pass": pass, "email": email,  });
        console.log(data);
        // Sending data with the request
        xhr.send(data);
    };
 
    return (
        <>
            {/* Card del Login */}
            <div
                className=" z-10 h-full w-full max-w-md backdrop-blur-md rounded-2xl mx-4 shadow-2xl"
                style={{
                    backgroundColor: 'var(--background-color)',
                    borderColor: 'var(--border-color)',
                }}
            >
                <h2 className="text-3xl font-bold mb-8 " style={{ color: 'var(--color-white)' }}>
                    Accedi
                </h2>

                <form onSubmit={ handleSubmit }  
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
                                backgroundColor: 'var(--background-color)',
                                borderColor: 'var(--border-color)',
                                color: 'var(--color-white)'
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
                                backgroundColor: 'var(--background-color)',
                                borderColor: 'var(--border-color)',
                                color: 'var(--color-white)'
                            }}
                            required
                        />
                    </div>

                    {/* submit button */}
                    <button
                        type="submit"
                        className="w-full py-4 font-bold rounded-xl transition-all duration-300 transform active:scale-95 shadow-lg"
                        style={{
                            backgroundColor: 'var(--background-white)', 
                            color: 'var(--text-color)' // Testo scuro per contrasto
                        }}
                    >
                        Accedi
                    </button>

                    {/*  */}

                    <div className="flex items-center justify-between text-sm" style={{ color: 'var(--border-color)' }}>
                        <label className="flex items-center cursor-pointer">
                            <input type="checkbox" className="mr-2 accent-[var(--color)]" />
                            <span>Ricordami</span>
                        </label>
                        <a href="#" className="hover:underline" style={{color: 'var(--text-color)'}}>Serve aiuto?</a>
                    </div>
                </form>

                <div className="mt-12 border-t border-[var(--color)]/30 text-" style={{ color: 'var(--border-color)' }}>
                    <p>
                        Nuovo utente?
                        <a href="#" className="font-bold ml-1 hover:underline float-right" style={{ color: 'var(--text-color)' }}>
                            Registrati ora
                        </a>
                    </p>
                </div>
            </div>
        </>
    );
};

export default Login
